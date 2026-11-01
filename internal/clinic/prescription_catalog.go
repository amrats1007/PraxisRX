package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

func normalizePrescription(ctx context.Context, tx *sql.Tx, raw json.RawMessage, source string) (json.RawMessage, error) {
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil {
		return raw, nil
	}
	if err := validatePrescriptionPrintOverrides(body); err != nil {
		return nil, err
	}
	medicines, ok := body["medicines"].([]any)
	if !ok {
		return raw, nil
	}
	selected := false
	for _, value := range medicines {
		if m, ok := value.(map[string]any); ok && (textField(m, "medicineId") != "" || textField(m, "doseId") != "") {
			selected = true
		}
	}
	if !selected {
		return raw, nil
	}
	previous := map[string]map[string]any{}
	if source != "" {
		var stored string
		if e := tx.QueryRowContext(ctx, "SELECT body FROM records WHERE id=?", source).Scan(&stored); e != nil {
			return nil, e
		}
		var b map[string]any
		json.Unmarshal([]byte(stored), &b)
		if rows, ok := b["medicines"].([]any); ok {
			for _, v := range rows {
				if m, ok := v.(map[string]any); ok && textField(m, "medicineId") != "" {
					previous[textField(m, "medicineId")+"|"+textField(m, "doseId")] = m
				}
			}
		}
	}
	var stored string
	e := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='clinicalMasterData'").Scan(&stored)
	if e != nil && e != sql.ErrNoRows {
		return nil, e
	}
	var catalog config.ClinicalMasters
	if stored != "" && (json.Unmarshal([]byte(stored), &catalog) != nil || !catalog.Valid()) {
		return nil, core.E("invalid_configuration", 409)
	}
	for i, value := range medicines {
		m, ok := value.(map[string]any)
		if !ok {
			return nil, core.E("invalid_input", 400)
		}
		mid, did := textField(m, "medicineId"), textField(m, "doseId")
		if mid == "" && did == "" {
			continue
		}
		if old := previous[mid+"|"+did]; old != nil {
			snapshot := make(map[string]any, len(old))
			for key, value := range old {
				snapshot[key] = value
			}
			applyPrescriptionRowLayout(snapshot, m)
			medicines[i] = snapshot
			continue
		}
		found := false
		for _, medicine := range catalog.Medications {
			if medicine.ID != mid || !medicine.Enabled {
				continue
			}
			for _, dose := range medicine.Doses {
				if dose.ID != did || !dose.Enabled {
					continue
				}
				snapshot := map[string]any{"medicineId": mid, "doseId": did, "name": medicine.NameEn, "nameAr": medicine.NameAr, "nameEn": medicine.NameEn, "doseNameAr": dose.NameAr, "doseNameEn": dose.NameEn}
				applyPrescriptionRowLayout(snapshot, m)
				if dose.Amount > 0 {
					snapshot["amount"], snapshot["unit"], snapshot["schedule"] = dose.Amount, dose.Unit, dose.Schedule
					snapshot["duration"], snapshot["instructions"] = dose.Duration, dose.Instructions
				}
				medicines[i] = snapshot
				found = true
				break
			}
		}
		if !found {
			return nil, core.E("medication_dose_unavailable", 400)
		}
	}
	body["medicines"] = medicines
	return json.RawMessage(core.JSON(body)), nil
}
