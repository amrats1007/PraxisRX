package auth

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"

	"github.com/misktech/praxisrx/internal/core"
)

// Managed forms receive only their owned shared-key fields. Omission therefore
// means preserve; removing saved catalog items is represented inside that field.
// The ordinary expected-version check inside Command rejects concurrent saves.
func (s *Service) mergeManagedSetting(r *http.Request, a core.Actor, key string, incoming json.RawMessage) (json.RawMessage, error) {
	if a.ApplicationLevels == nil || key != "schedule" && key != "clinicalMasterData" && key != "security" {
		return incoming, nil
	}
	var patch map[string]json.RawMessage
	if !strictSetting(incoming, &patch) || patch == nil {
		return nil, core.E("invalid_configuration", 400)
	}
	var raw string
	err := s.e.DB.QueryRowContext(r.Context(), "SELECT value FROM settings WHERE key=?", key).Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	current := map[string]json.RawMessage{}
	if raw != "" && (json.Unmarshal([]byte(raw), &current) != nil || current == nil) {
		return nil, core.E("invalid_configuration", 409)
	}
	for field, value := range patch {
		if key == "clinicalMasterData" && field == "medicalHistoryFields" {
			merged, err := mergeManagedHistoryFields(a, current[field], value)
			if err != nil {
				return nil, err
			}
			current[field] = merged
			continue
		}
		apps := core.SettingsApplications(key, nil, map[string]any{field: core.DecodeJSON(value)})
		if len(apps) != 1 {
			return nil, core.E("invalid_configuration", 400)
		}
		if core.ApplicationLevel(a, apps[0]) < 1 {
			if !reflect.DeepEqual(core.DecodeJSON(current[field]), core.DecodeJSON(value)) {
				return nil, core.WithDetails(core.E("forbidden", 403), map[string]any{"applicationId": apps[0]})
			}
			continue
		}
		current[field] = value
	}
	return json.RawMessage(core.JSON(current)), nil
}

func mergeManagedHistoryFields(a core.Actor, previous, incoming json.RawMessage) (json.RawMessage, error) {
	old := core.EffectiveMedicalHistoryFields(core.DecodeJSON(previous))
	next, ok := core.DecodeJSON(incoming).([]any)
	if !ok {
		return nil, core.E("invalid_configuration", 400)
	}
	for _, item := range next {
		owner := core.MedicalHistoryFieldApplication(item)
		for _, saved := range old {
			oldField, _ := saved.(map[string]any)
			newField, _ := item.(map[string]any)
			if oldField["id"] == newField["id"] && core.MedicalHistoryFieldApplication(saved) != owner && core.ApplicationLevel(a, core.MedicalHistoryFieldApplication(saved)) < 1 {
				return nil, core.E("forbidden", 403)
			}
		}
	}
	partitions := map[string][]any{}
	for _, owner := range []string{"allergy-conditions", "medical-history"} {
		before, after := core.MedicalHistoryApplicationFields(old, owner), core.MedicalHistoryApplicationFields(next, owner)
		if core.ApplicationLevel(a, owner) < 1 {
			if len(after) > 0 && !reflect.DeepEqual(before, after) {
				return nil, core.WithDetails(core.E("forbidden", 403), map[string]any{"applicationId": owner})
			}
			partitions[owner] = before
		} else {
			partitions[owner] = after
		}
	}
	// Keep sibling positions stable, including for create-only actors: moving
	// an unchanged sibling would otherwise introduce a fictitious edit effect.
	merged := []any{}
	for _, saved := range old {
		owner := core.MedicalHistoryFieldApplication(saved)
		if items := partitions[owner]; len(items) > 0 {
			merged = append(merged, items[0])
			partitions[owner] = items[1:]
		}
	}
	for _, owner := range []string{"allergy-conditions", "medical-history"} {
		merged = append(merged, partitions[owner]...)
	}
	return json.RawMessage(core.JSON(merged)), nil
}

func projectSettingResult(a core.Actor, key string, result any) any {
	if a.ApplicationLevels == nil {
		return result
	}
	out, ok := result.(map[string]any)
	if !ok {
		return result
	}
	value, ok := out["value"]
	if !ok {
		return result
	}
	projected, allowed := scopedSetting(a, key, core.DecodeJSON([]byte(core.JSON(value))))
	if allowed {
		out["value"] = projected
	} else {
		out["value"] = map[string]any{}
	}
	return out
}
