package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

func validConfiguredVaccination(body map[string]any) bool {
	if !validConfiguredExamination(body) {
		return false
	}
	answers, _ := body["answers"].(map[string]any)
	for _, value := range answers {
		if historyValuePresent(value) {
			return true
		}
	}
	return false
}

func preserveVaccinationInventoryReferences(body, previous map[string]any) error {
	for _, key := range []string{"productId", "quantity", "containerId", "lotId", "stockDiscrepancyId"} {
		original, recorded := previous[key]
		if supplied, present := body[key]; present && (!recorded || core.JSON(supplied) != core.JSON(original)) {
			return core.E("administration_facts_immutable", 409)
		}
		if recorded {
			body[key] = original
		}
	}
	return nil
}

func normalizeVaccination(ctx context.Context, tx *sql.Tx, kind string, raw json.RawMessage, source string) (json.RawMessage, error) {
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil {
		return nil, core.E("invalid_input", 400)
	}
	if source == "" {
		for _, key := range []string{"productId", "quantity", "containerId", "lotId", "stockDiscrepancyId"} {
			if _, present := body[key]; present {
				return nil, core.E("invalid_input", 400)
			}
		}
	}
	_, configured := body["answers"]
	var previous map[string]any
	if source != "" {
		var saved string
		if err := tx.QueryRowContext(ctx, `SELECT body FROM records WHERE id=?`, source).Scan(&saved); err != nil {
			return nil, err
		}
		if json.Unmarshal([]byte(saved), &previous) != nil {
			return nil, core.E("invalid_configuration", 409)
		}
		if err := preserveVaccinationInventoryReferences(body, previous); err != nil {
			return nil, err
		}
		if _, ok := previous["fields"]; ok {
			configured = true
		}
	}
	// Canonical field projection must also retain immutable references from an
	// archived record when the physician edits unrelated clinical details.
	finish := func(result json.RawMessage, err error) (json.RawMessage, error) {
		if err != nil || source == "" {
			return result, err
		}
		var out map[string]any
		if json.Unmarshal(result, &out) != nil {
			return nil, core.E("invalid_configuration", 409)
		}
		if err := preserveVaccinationInventoryReferences(out, previous); err != nil {
			return nil, err
		}
		return json.RawMessage(core.JSON(out)), nil
	}
	if !configured && source != "" {
		delete(body, "vaccinationEncounterId")
		if group := textField(previous, "vaccinationEncounterId"); group != "" {
			body["vaccinationEncounterId"] = group
		}
		return json.RawMessage(core.JSON(body)), nil
	}
	var catalogRaw string
	var version int64
	err := tx.QueryRowContext(ctx, `SELECT value,version FROM settings WHERE key='clinicalMasterData'`).Scan(&catalogRaw, &version)
	if err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	var catalog config.ClinicalMasters
	if catalogRaw != "" && (json.Unmarshal([]byte(catalogRaw), &catalog) != nil || !catalog.Valid()) {
		return nil, core.E("invalid_configuration", 409)
	}
	if body["scheduleConfirmation"] == true || previous["scheduleConfirmation"] == true {
		return finish(normalizeScheduleConfirmation(kind, body, previous, catalog, version))
	}
	if !configured {
		definitions := catalog.VaccinationFields(kind)
		if definitions != nil {
			return nil, core.E("clinical_fields_required", 400)
		}
		// Legacy API clients remain compatible until the clinic configures that form.
		delete(body, "vaccinationEncounterId")
		return json.RawMessage(core.JSON(body)), nil
	}
	var fields []config.ExaminationField
	if _, saved := previous["fields"]; saved {
		var valid bool
		fields, valid = examinationDefinitions(previous)
		if !valid {
			return nil, core.E("invalid_configuration", 409)
		}
	} else {
		if claimed, present := body["vaccinationSettingsVersion"]; present && claimed != float64(version) {
			return nil, core.E("conflict", 409)
		}
		definitions := catalog.VaccinationFields(kind)
		fields = config.ActiveExaminationFields(config.VaccinationDefinitions(kind, definitions))
	}
	// Only canonical definitions and their answers enter a configured record.
	if kind == "vaccination_recommendation" && ctx.Value(optionalVaccinationRecommendation{}) == true {
		for i := range fields {
			fields[i].Required = false
		}
	}
	if answers, ok := body["answers"].(map[string]any); ok {
		config.RemoveHiddenExaminationAnswers(fields, answers)
	}
	out := map[string]any{"fields": fields, "answers": body["answers"], "vaccinationSettingsVersion": version}
	if group := textField(previous, "vaccinationEncounterId"); group != "" {
		out["vaccinationEncounterId"] = group
	}
	if amendment, ok := body["amendment"]; ok {
		out["amendment"] = amendment
	}
	if !validConfiguredVaccination(out) {
		return nil, core.E("clinical_fields_required", 400)
	}
	answers := body["answers"].(map[string]any)
	for _, key := range []string{"vaccineName", "administeredDate", "targetDate", "doseLabel", "doseAmount", "doseUnit", "doseStatus", "source", "evidenceNote", "site", "lotNumber", "notes", "instructions", "timeframe"} {
		if value, ok := answers[key]; ok {
			out[key] = value
		}
	}
	for _, field := range fields {
		if field.ID != "vaccineName" || (field.Type != "select" && field.Type != "radio" && field.Type != "multiselect") {
			continue
		}
		selected := []any{answers[field.ID]}
		if multiple, ok := answers[field.ID].([]any); ok {
			selected = multiple
		}
		names := []string{}
		for _, id := range selected {
			for _, option := range field.Options {
				if id == option.ID {
					names = append(names, option.NameAr)
					break
				}
			}
		}
		out["vaccineName"] = strings.Join(names, "، ")
	}
	id := textField(body, "scheduleDoseId")
	if id != "" {
		if old, ok := previous["scheduleDose"].(map[string]any); ok && textField(old, "id") == id {
			out["scheduleDose"] = old
		} else {
			found := false
			if catalog.VaccinationSchedule != nil {
				for _, row := range catalog.VaccinationSchedule.Rows {
					if row.ID == id && row.Enabled {
						out["scheduleDose"] = row
						found = true
						break
					}
				}
			}
			if !found {
				return nil, core.E("invalid_configuration", 409)
			}
		}
		out["scheduleDoseId"] = id
	}
	return finish(json.RawMessage(core.JSON(out)), nil)
}

func configuredVaccinationDate(raw json.RawMessage, now time.Time) error {
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil {
		return core.E("invalid_input", 400)
	}
	if _, configured := body["fields"]; !configured {
		return nil
	}
	date := textField(body, "administeredDate")
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return err
	}
	if clinicalDate(date) && date > now.In(loc).Format("2006-01-02") {
		return core.E("future_history_date", 400)
	}
	return nil
}
