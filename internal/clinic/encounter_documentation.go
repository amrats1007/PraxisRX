package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
)

func validEncounter(kind string, body map[string]any) bool {
	switch kind {
	case "medical_examination":
		if _, ok := body["fields"]; ok {
			return validConfiguredExamination(body)
		}
		findings, ok := body["findings"].([]any)
		if !ok || len(findings) == 0 {
			return false
		}
		for _, value := range findings {
			item, ok := value.(map[string]any)
			if !ok || !required(textField(item, "item")) || !required(textField(item, "finding")) {
				return false
			}
		}
	case "diagnosis":
		diagnosisType := textField(body, "diagnosisType")
		description, provided := body["description"]
		_, textDescription := description.(string)
		return (diagnosisType == "provisional" || diagnosisType == "final") && required(textField(body, "diagnosisId")) && (!provided || textDescription)
	}
	return true
}

// Keep the labels selected for a saved diagnosis when its catalog entry changes.
func normalizeEncounter(ctx context.Context, tx *sql.Tx, kind string, raw json.RawMessage, source string) (json.RawMessage, error) {
	if kind == "vaccination_history" || kind == "vaccination_recommendation" || kind == "vaccination_administration" {
		return normalizeVaccination(ctx, tx, kind, raw, source)
	}
	if kind == "longitudinal_history" {
		return normalizeMedicalHistory(ctx, tx, raw, source)
	}
	if customTabKind(kind) {
		return normalizeCustomTab(ctx, tx, kind, raw, source)
	}
	if kind == "prescription" {
		return normalizePrescription(ctx, tx, raw, source)
	}
	if kind != "medical_examination" && kind != "diagnosis" {
		return raw, nil
	}
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil {
		return nil, core.E("invalid_input", 400)
	}
	if kind == "medical_examination" {
		if _, legacy := body["findings"]; !legacy {
			return normalizeExamination(ctx, tx, body, source)
		}
		if !validEncounter(kind, body) {
			return nil, core.E("invalid_input", 400)
		}
		return raw, nil
	}
	if !validEncounter(kind, body) {
		return nil, core.E("invalid_input", 400)
	}
	id := textField(body, "diagnosisId")
	var selected config.MasterItem
	categorySaved := false
	if source != "" {
		var previousRaw string
		if err := tx.QueryRowContext(ctx, "SELECT body FROM records WHERE id=?", source).Scan(&previousRaw); err != nil {
			return nil, err
		}
		var previous map[string]any
		if json.Unmarshal([]byte(previousRaw), &previous) == nil && textField(previous, "diagnosisId") == id {
			selected = config.MasterItem{ID: id, NameAr: textField(previous, "diagnosisNameAr"), NameEn: textField(previous, "diagnosisNameEn"), Code: textField(previous, "diagnosisCode"), Category: textField(previous, "diagnosisCategory")}
			_, categorySaved = previous["diagnosisCategory"]
		}
	}
	if selected.NameAr == "" || selected.NameEn == "" || !categorySaved {
		var catalogRaw string
		err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='clinicalMasterData'").Scan(&catalogRaw)
		if err != nil && err != sql.ErrNoRows {
			return nil, err
		}
		var catalog config.ClinicalMasters
		if catalogRaw != "" && (json.Unmarshal([]byte(catalogRaw), &catalog) != nil || !catalog.Valid()) {
			return nil, core.E("invalid_configuration", 409)
		}
		for _, item := range catalog.Diagnoses {
			if item.ID == id {
				if selected.NameAr != "" && selected.NameEn != "" {
					selected.Category = item.Category
				} else if item.Enabled {
					selected = item
				}
				break
			}
		}
	}
	if selected.ID == "" || selected.NameAr == "" || selected.NameEn == "" {
		return nil, core.E("diagnosis_unavailable", 400)
	}
	body["diagnosisNameAr"] = selected.NameAr
	body["diagnosisNameEn"] = selected.NameEn
	body["diagnosisCode"] = selected.Code
	body["diagnosisCategory"] = selected.Category
	body["description"] = strings.TrimSpace(textField(body, "description"))
	return json.RawMessage(core.JSON(body)), nil
}
