package core

import (
	"context"
	"database/sql"
	"errors"

	"github.com/misktech/praxisrx/internal/identity"
)

// TestResultVisitColumn projects the capture context without moving the original order or record.
const TestResultVisitColumn = `COALESCE((SELECT json_extract(r.body,'$.resultVisitId') FROM records r WHERE r.kind='test_result' AND r.patient_id=test_orders.patient_id AND json_extract(r.body,'$.testOrderId')=test_orders.id AND r.status='saved' ORDER BY COALESCE(json_extract(r.body,'$.orderVersion'),0) DESC,r.created_at DESC,r.id DESC LIMIT 1),'') AS result_visit_id`

// ResultCaptureVisit is shared by text and document saves. Corrections retain the first capture visit.
func ResultCaptureVisit(ctx context.Context, tx *sql.Tx, patient, order, requested string) (string, error) {
	if requested != "" {
		var owner string
		err := tx.QueryRowContext(ctx, `SELECT patient_id FROM visits WHERE id=?`, requested).Scan(&owner)
		if errors.Is(err, sql.ErrNoRows) {
			return "", E("invalid_visit", 400)
		}
		if err != nil {
			return "", err
		}
		root, err := identity.CanonicalPatient(ctx, tx, patient)
		if err != nil {
			return "", err
		}
		visitRoot, err := identity.CanonicalPatient(ctx, tx, owner)
		if err != nil {
			return "", err
		}
		if root != visitRoot {
			return "", E("invalid_visit", 400)
		}
	}
	var previous string
	err := tx.QueryRowContext(ctx, `SELECT COALESCE(json_extract(body,'$.resultVisitId'),'') FROM records WHERE patient_id=? AND kind='test_result' AND json_extract(body,'$.testOrderId')=? ORDER BY COALESCE(json_extract(body,'$.orderVersion'),0) DESC,created_at DESC,id DESC LIMIT 1`, patient, order).Scan(&previous)
	if err == nil {
		// Older results without capture metadata keep their original historical meaning.
		return previous, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	return requested, nil
}
