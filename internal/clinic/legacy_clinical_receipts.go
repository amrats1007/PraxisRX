package clinic

import (
	"context"
	"database/sql"

	"github.com/misktech/praxisrx/internal/core"
)

// Only obsolete DTOs need a response adapter. Ordinary modern receipts retain
// their immutable snapshot semantics, including later version/restriction edits.
func legacyClinicalDTO(value any) bool {
	row, ok := value.(map[string]any)
	if !ok {
		return false
	}
	for _, key := range []string{"signedBy", "signedAt", "reviewedBy", "reviewedAt"} {
		if _, exists := row[key]; exists {
			return true
		}
	}
	switch textField(row, "status") {
	case "draft", "signed", "reviewed", "reviewed_signed", "result_received":
		return true
	}
	return false
}

func (s *Service) projectLegacyClinicalReceipt(ctx context.Context, action, resource string, value any) (any, error) {
	row, ok := value.(map[string]any)
	if !ok {
		return value, nil
	}
	var kind string
	switch action {
	case "record.create", "record.restrict", "profile.create", "record.vaccination_history", "record.vaccination_recommendation", "chat.save_clinical":
		kind = "record"
	case "test.create", "test.update", "test.result", "test.cancel":
		kind = "order"
	case "external.capture", "external.correct":
		kind = "external"
	case "record.vaccination_encounter":
		kind = "vaccination"
	default:
		return value, nil
	}
	if kind == "vaccination" {
		if !legacyClinicalDTO(row["history"]) && !legacyClinicalDTO(row["next"]) {
			return value, nil
		}
	} else if !legacyClinicalDTO(row) {
		return value, nil
	}
	tx, err := s.E.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	switch kind {
	case "record":
		if action == "record.restrict" {
			if textField(row, "id") != resource {
				return nil, core.E("not_found", 404)
			}
		} else if action != "chat.save_clinical" && textField(row, "patientId") != resource {
			return nil, core.E("not_found", 404)
		}
		return reloadLegacyRecord(ctx, tx, row)
	case "order":
		if action == "test.create" {
			if textField(row, "patientId") != resource {
				return nil, core.E("not_found", 404)
			}
		} else if textField(row, "id") != resource {
			return nil, core.E("not_found", 404)
		}
		if textField(row, "id") == "" || textField(row, "patientId") == "" {
			return nil, core.E("not_found", 404)
		}
		return one(ctx, tx, "SELECT "+orderCols+" FROM test_orders WHERE id=? AND patient_id=? AND COALESCE(visit_id,'')=? AND status IN ('ordered','resulted','cancelled')", textField(row, "id"), textField(row, "patientId"), textField(row, "visitId"))
	case "external":
		if action == "external.capture" && textField(row, "patientId") != resource || action == "external.correct" && textField(row, "sourceId") != resource {
			return nil, core.E("not_found", 404)
		}
		x, err := externalGet(ctx, tx, textField(row, "id"))
		if err != nil {
			return nil, err
		}
		if x.PatientID != textField(row, "patientId") || x.VisitID != textField(row, "visitId") || x.RecordID != textField(row, "recordId") || x.SourceID != textField(row, "sourceId") || (x.Status != "captured" && x.Status != "superseded") {
			return nil, core.E("not_found", 404)
		}
		return x, nil
	case "vaccination":
		out := make(map[string]any, len(row))
		for key, value := range row {
			out[key] = value
		}
		for _, part := range []string{"history", "next"} {
			if !legacyClinicalDTO(row[part]) {
				continue
			}
			original := row[part].(map[string]any)
			if textField(original, "patientId") != resource {
				return nil, core.E("not_found", 404)
			}
			current, err := reloadLegacyRecord(ctx, tx, original)
			if err != nil {
				return nil, err
			}
			out[part] = current
		}
		return out, nil
	}
	return value, nil
}

func reloadLegacyRecord(ctx context.Context, q queryer, original map[string]any) (map[string]any, error) {
	if textField(original, "id") == "" || textField(original, "patientId") == "" || textField(original, "kind") == "" {
		return nil, core.E("not_found", 404)
	}
	// Reload the original snapshot, never the latest child. Exact anchors prevent
	// a cached identity from becoming authority over a reassigned/corrupt row.
	return one(ctx, q, "SELECT "+recordCols+" FROM records WHERE id=? AND patient_id=? AND kind=? AND COALESCE(visit_id,'')=? AND source_id IS ? AND status IN ('saved','superseded') AND "+externalRecordIntegrity, textField(original, "id"), textField(original, "patientId"), textField(original, "kind"), textField(original, "visitId"), nullable(textField(original, "sourceId")))
}
