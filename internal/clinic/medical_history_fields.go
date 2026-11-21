package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

var legacyHistoryKeys = []string{"birthHistory", "medicalHistory", "surgicalHistory", "familyHistory"}

var medicalHistorySections = []string{"allergies", "chronic_conditions", "history"}

// Snapshots from before section saves were introduced represent complete forms.
// Normalization replaces client flags before validation reads this metadata.
func completedHistorySections(profile map[string]any) map[string]bool {
	complete := map[string]bool{}
	flags, tracked := profile["historySections"].(map[string]any)
	for _, section := range medicalHistorySections {
		if !tracked {
			complete[section] = true
		} else {
			complete[section], _ = flags[section].(bool)
		}
	}
	return complete
}

func mergeMedicalHistorySection(submitted, previous map[string]any, section string) map[string]any {
	merged := map[string]any{}
	for key, value := range previous {
		merged[key] = value
	}
	for _, pair := range [][2]string{{"allergyAssessment", "allergies"}, {"conditionAssessment", "chronicConditions"}} {
		if _, present := merged[pair[0]]; !present {
			merged[pair[0]] = "unknown"
		}
		if _, present := merged[pair[1]]; !present {
			merged[pair[1]] = []any{}
		}
	}
	keys := []string{"historyAnswers", "retainedHistoryEntries"}
	keys = append(keys, legacyHistoryKeys...)
	if section == "allergies" {
		keys = []string{"allergyAssessment", "allergies"}
	} else if section == "chronic_conditions" {
		keys = []string{"conditionAssessment", "chronicConditions"}
	}
	for _, key := range keys {
		delete(merged, key)
		if value, present := submitted[key]; present {
			merged[key] = value
		}
	}
	return merged
}

func historyFields(value any) ([]config.ExaminationField, bool) {
	var fields []config.ExaminationField
	raw, err := json.Marshal(value)
	if err != nil || json.Unmarshal(raw, &fields) != nil || fields == nil || !config.ValidMedicalHistoryFields(fields) {
		return nil, false
	}
	return fields, true
}

func historyValuePresent(value any) bool {
	if value == nil {
		return false
	}
	if s, ok := value.(string); ok {
		return strings.TrimSpace(s) != ""
	}
	if a, ok := value.([]any); ok {
		return len(a) > 0
	}
	return true
}

func profileHistoryAnswers(profile map[string]any) map[string]any {
	answers := map[string]any{}
	if saved, ok := profile["historyAnswers"].(map[string]any); ok {
		for key, value := range saved {
			answers[key] = value
		}
	}
	for _, key := range legacyHistoryKeys {
		if _, ok := answers[key]; !ok {
			if value, exists := profile[key]; exists {
				answers[key] = value
			}
		}
	}
	return answers
}

// A retained entry is reviewed on its own, so its link to another field of
// the retired form is irrelevant and cannot be resolved.
func withoutDisplayCondition(value any) any {
	field, ok := value.(map[string]any)
	if !ok {
		return value
	}
	copied := map[string]any{}
	for key, item := range field {
		if key != "showWhen" {
			copied[key] = item
		}
	}
	return copied
}

func validateHistoryProfile(profile map[string]any) error {
	complete := completedHistorySections(profile)
	if raw, present := profile["retainedHistoryEntries"]; present {
		entries, ok := raw.([]any)
		if !ok || len(entries) > 1000 {
			return core.E("invalid_profile", 400)
		}
		for _, value := range entries {
			entry, ok := value.(map[string]any)
			if !ok {
				return core.E("invalid_profile", 400)
			}
			fields, valid := historyFields([]any{withoutDisplayCondition(entry["field"])})
			if !valid || fields[0].Type == "allergies" || fields[0].Type == "chronic_conditions" || !historyValuePresent(entry["value"]) {
				return core.E("invalid_profile", 400)
			}
			// Retain unfinished entries as saved notes; requirements and format
			// rules apply to current answers, not a retired input's old constraints.
			field := fields[0]
			field.Required = false
			switch field.Type {
			case "date", "time", "datetime-local", "email", "url":
				field.Type = "text"
			}
			if !validExaminationAnswer(field, entry["value"]) {
				return core.E("invalid_profile", 400)
			}
		}
	}
	raw, present := profile["historyFields"]
	if !present {
		return nil
	}
	fields, ok := historyFields(raw)
	if !ok {
		return core.E("invalid_profile", 400)
	}
	answers, ok := profile["historyAnswers"].(map[string]any)
	if !ok {
		return core.E("invalid_profile", 400)
	}
	known := map[string]bool{}
	visible := config.VisibleExaminationFields(fields, answers)
	for _, field := range fields {
		if field.Type == "allergies" || field.Type == "chronic_conditions" {
			assessment := "allergyAssessment"
			if field.Type == "chronic_conditions" {
				assessment = "conditionAssessment"
			}
			if field.Required && complete[field.Type] && textField(profile, assessment) == "unknown" {
				return core.E("clinical_fields_required", 400)
			}
			continue
		}
		known[field.ID] = true
		if !visible[field.ID] {
			if historyValuePresent(answers[field.ID]) {
				return core.E("invalid_profile", 400)
			}
			continue
		}
		if !complete["history"] {
			field.Required = false
		}
		if !validExaminationAnswer(field, answers[field.ID]) {
			return core.E("clinical_fields_required", 400)
		}
	}
	for id := range answers {
		if !known[id] {
			return core.E("invalid_profile", 400)
		}
	}
	return nil
}

// The current clinic definition controls new revisions. Retired answers retain
// their saved labels/types, while the original saved record stays immutable.
func normalizeMedicalHistory(ctx context.Context, tx *sql.Tx, raw json.RawMessage, source string) (json.RawMessage, error) {
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil {
		return nil, core.E("invalid_profile", 400)
	}
	profile, ok := body["profile"].(map[string]any)
	if !ok {
		return nil, core.E("invalid_profile", 400)
	}
	section := ""
	if marker, present := body["historySection"]; present {
		section, ok = marker.(string)
		if !ok || (section != "allergies" && section != "chronic_conditions" && section != "history") {
			return nil, core.E("invalid_profile", 400)
		}
		delete(body, "historySection")
	}
	var setting string
	var version int64
	err := tx.QueryRowContext(ctx, `SELECT value,version FROM settings WHERE key='clinicalMasterData'`).Scan(&setting, &version)
	if err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	var catalog config.ClinicalMasters
	if setting != "" && (json.Unmarshal([]byte(setting), &catalog) != nil || !catalog.Valid()) {
		return nil, core.E("invalid_configuration", 409)
	}
	if claimed, present := profile["historySettingsVersion"]; present {
		number, ok := claimed.(float64)
		if !ok || number != float64(version) {
			return nil, core.E("conflict", 409)
		}
	}
	fields := []config.ExaminationField{}
	byID := map[string]config.ExaminationField{}
	sections := map[string]bool{}
	for _, field := range config.ActiveExaminationFields(config.MedicalHistoryDefinitions(catalog.MedicalHistoryFields)) {
		fields = append(fields, field)
		byID[field.ID] = field
		sections[field.Type] = true
	}
	previous := map[string]any{}
	if source != "" {
		var oldRaw string
		if err := tx.QueryRowContext(ctx, `SELECT body FROM records WHERE id=?`, source).Scan(&oldRaw); err != nil {
			return nil, err
		}
		var oldBody map[string]any
		if json.Unmarshal([]byte(oldRaw), &oldBody) != nil {
			return nil, core.E("invalid_profile", 409)
		}
		previous, _ = oldBody["profile"].(map[string]any)
		if previous == nil {
			return nil, core.E("invalid_profile", 409)
		}
	}
	complete := map[string]bool{"allergies": true, "chronic_conditions": true, "history": true}
	if section != "" {
		complete = map[string]bool{"allergies": false, "chronic_conditions": false, "history": false}
		if source != "" {
			complete = completedHistorySections(previous)
		}
		complete[section] = true
		profile = mergeMedicalHistorySection(profile, previous, section)
		body["profile"] = profile
	}
	// The normalizer is the only owner of completion metadata. Full-form writes
	// retain their original all-sections validation even if clients claim otherwise.
	profile["historySections"] = complete
	for _, section := range []struct{ kind, assessment, rows string }{{"allergies", "allergyAssessment", "allergies"}, {"chronic_conditions", "conditionAssessment", "chronicConditions"}} {
		if !sections[section.kind] && source != "" {
			profile[section.assessment] = previous[section.assessment]
			profile[section.rows] = previous[section.rows]
		}
	}
	requested, _ := profile["historyAnswers"].(map[string]any)
	if _, present := profile["historyAnswers"]; present && requested == nil {
		return nil, core.E("invalid_profile", 400)
	}
	if section == "" || section == "history" {
		for id := range requested {
			field, exists := byID[id]
			if !exists || field.Type == "allergies" || field.Type == "chronic_conditions" {
				return nil, core.E("invalid_profile", 400)
			}
		}
	}
	values := profileHistoryAnswers(profile)
	if requested != nil {
		values = requested
	}
	answers := map[string]any{}
	for _, field := range fields {
		if field.Type == "allergies" || field.Type == "chronic_conditions" {
			continue
		}
		if value := values[field.ID]; historyValuePresent(value) {
			answers[field.ID] = value
		}
	}
	config.RemoveHiddenExaminationAnswers(fields, answers)
	archive := []any{}
	if entries, ok := previous["historyArchive"].([]any); ok {
		archive = append(archive, entries...)
	}
	oldFields, valid := historyFields(previous["historyFields"])
	if !valid {
		oldFields = config.MedicalHistoryDefinitions(nil)
	}
	oldAnswers := profileHistoryAnswers(previous)
	archived := map[string]bool{}
	for _, entry := range archive {
		archived[core.JSON(entry)] = true
	}
	for _, old := range oldFields {
		if old.Type == "allergies" || old.Type == "chronic_conditions" {
			continue
		}
		current, exists := byID[old.ID]
		value := oldAnswers[old.ID]
		if historyValuePresent(value) && (!exists || core.JSON(current) != core.JSON(old)) {
			entry := map[string]any{"field": old, "value": value}
			if !archived[core.JSON(entry)] {
				archive = append(archive, entry)
				archived[core.JSON(entry)] = true
			}
		}
	}
	profile["historyFields"] = fields
	profile["historyAnswers"] = answers
	profile["historyArchive"] = archive
	// These are physician-entered snapshots retained while reviewing a changed
	// configuration. They never become canonical definitions or satisfy current
	// required answers; the separate server-derived historyArchive stays intact.
	retained := []any{}
	seenRetained := map[string]bool{}
	for _, owner := range []map[string]any{previous, profile} {
		if rawEntries, present := owner["retainedHistoryEntries"]; present {
			entries, ok := rawEntries.([]any)
			if !ok {
				return nil, core.E("invalid_profile", 400)
			}
			for _, entry := range entries {
				if !seenRetained[core.JSON(entry)] {
					retained = append(retained, entry)
					seenRetained[core.JSON(entry)] = true
				}
			}
		}
	}
	profile["retainedHistoryEntries"] = retained
	profile["historySettingsVersion"] = version
	for _, key := range legacyHistoryKeys {
		delete(profile, key)
		if value, ok := answers[key].(string); ok {
			profile[key] = value
		}
	}
	// Round-trip Go definitions so typed validation sees the same JSON shape as reads.
	encoded := core.JSON(body)
	var normalized map[string]any
	json.Unmarshal([]byte(encoded), &normalized)
	if err := validateProfile(normalized["profile"].(map[string]any)); err != nil {
		return nil, err
	}
	return json.RawMessage(encoded), nil
}
