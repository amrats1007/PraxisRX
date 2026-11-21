package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

func customTabKind(kind string) bool {
	return strings.HasPrefix(kind, config.CustomClinicalTabKindPrefix)
}

// normalizeCustomTab snapshots the administrator-defined fields and tab names
// into the record, exactly like configured examinations. Amendments keep the
// definitions saved with the original record so later layout edits never
// reinterpret documented answers.
func normalizeCustomTab(ctx context.Context, tx *sql.Tx, kind string, raw json.RawMessage, source string) (json.RawMessage, error) {
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil || body == nil {
		return nil, core.E("invalid_input", 400)
	}
	answers, _ := body["answers"].(map[string]any)
	next := map[string]any{"answers": answers}
	if source != "" {
		var previousRaw string
		if err := tx.QueryRowContext(ctx, "SELECT body FROM records WHERE id=?", source).Scan(&previousRaw); err != nil {
			return nil, err
		}
		var previous map[string]any
		if json.Unmarshal([]byte(previousRaw), &previous) != nil {
			return nil, core.E("invalid_configuration", 409)
		}
		if _, valid := examinationDefinitions(previous); !valid {
			return nil, core.E("invalid_configuration", 409)
		}
		next["fields"] = previous["fields"]
		next["tabNameAr"] = previous["tabNameAr"]
		next["tabNameEn"] = previous["tabNameEn"]
	} else {
		var catalogRaw string
		err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='clinicalMasterData'").Scan(&catalogRaw)
		if err != nil && err != sql.ErrNoRows {
			return nil, err
		}
		var catalog config.ClinicalMasters
		if catalogRaw != "" && (json.Unmarshal([]byte(catalogRaw), &catalog) != nil || !catalog.Valid()) {
			return nil, core.E("invalid_configuration", 409)
		}
		tab, ok := catalog.ClinicalTabs.CustomClinicalTab(kind)
		if !ok || !tab.Enabled {
			return nil, core.E("clinical_tab_unavailable", 400)
		}
		fields := config.ActiveExaminationFields(tab.Fields)
		if len(fields) == 0 {
			return nil, core.E("clinical_tab_unavailable", 400)
		}
		next["fields"] = fields
		next["tabNameAr"] = tab.NameAr
		next["tabNameEn"] = tab.NameEn
	}
	if fields, valid := examinationDefinitions(next); valid && answers != nil {
		config.RemoveHiddenExaminationAnswers(fields, answers)
	}
	encoded := core.JSON(next)
	var normalized map[string]any
	json.Unmarshal([]byte(encoded), &normalized)
	if !validCustomTab(normalized) {
		return nil, core.E("clinical_fields_required", 400)
	}
	return json.RawMessage(encoded), nil
}

func validCustomTab(body map[string]any) bool {
	return required(textField(body, "tabNameAr")) && required(textField(body, "tabNameEn")) && validConfiguredExamination(body)
}
