package operations

import (
	"context"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// National IDs accompany patient summaries only for staff who can read registry
// data. Load a page in batches rather than adding a patient request per row.
func addPatientNationalIDs(ctx context.Context, q queryer, actor core.Actor, items []map[string]any) error {
	if actor.Portal != "staff" || !actor.Can("patients.read") {
		return nil
	}
	ids := []any{}
	seen := map[string]bool{}
	for _, item := range items {
		id, _ := item["patientId"].(string)
		if id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	values := map[string]string{}
	for start := 0; start < len(ids); start += 400 {
		end := start + 400
		if end > len(ids) {
			end = len(ids)
		}
		args := ids[start:end]
		patients, err := rows(ctx, q, "SELECT id,national_id FROM patients WHERE id IN ("+strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")+")", args...)
		if err != nil {
			return err
		}
		for _, patient := range patients {
			values[patient["id"].(string)], _ = patient["nationalId"].(string)
		}
	}
	for _, item := range items {
		id, _ := item["patientId"].(string)
		if value := values[id]; value != "" {
			item["nationalId"] = value
		}
	}
	return nil
}

func addReceptionNationalIDs(ctx context.Context, q queryer, actor core.Actor, visits []*ReceptionRow) error {
	if actor.Portal != "staff" || !actor.Can("patients.read") {
		return nil
	}
	items := make([]map[string]any, len(visits))
	for i, visit := range visits {
		items[i] = map[string]any{"patientId": visit.PatientID}
	}
	if err := addPatientNationalIDs(ctx, q, actor, items); err != nil {
		return err
	}
	for i, visit := range visits {
		visit.NationalID, _ = items[i]["nationalId"].(string)
	}
	return nil
}
