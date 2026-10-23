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
	if a.ApplicationLevels == nil || key != "schedule" && key != "clinicalMasterData" {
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
