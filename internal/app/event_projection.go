package app

import (
	"context"
	"database/sql"
	"errors"

	"github.com/misktech/praxisrx/internal/core"
)

// projectEvent preserves the immutable outbox entry while giving guardians a
// patient-scoped refresh signal when clinical content becomes hidden. The event
// never includes the protected record/order identifier or its contents.
func (a *App) projectEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, error) {
	if user.Portal != "guardian" || (event.Action != "record.restrict" && event.Action != "test.result" && event.Action != "test.attachment") {
		return event, a.visibleEvent(ctx, user, actor, event.Action, event.Resource), nil
	}
	var patient string
	var err error
	if event.Action == "record.restrict" {
		// Restricting an ancestor also hides any signed descendant, even if that
		// ancestor is now superseded and no longer directly visible.
		err = a.Engine.DB.QueryRowContext(ctx, `WITH RECURSIVE affected(id,patient_id,status) AS (
   SELECT id,patient_id,status FROM records WHERE id=?
   UNION SELECT r.id,r.patient_id,r.status FROM records r JOIN affected parent ON r.source_id=parent.id
  ) SELECT r.patient_id FROM affected r JOIN bindings b ON b.patient_id=r.patient_id JOIN users u ON u.id=b.guardian_id
  WHERE r.status='signed' AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian' LIMIT 1`, event.Resource, user.ID).Scan(&patient)
		event.Action = "record.visibility.changed"
	} else {
		// A new result/delivery invalidates previously signed results while the new
		// revision awaits review. Initial unreviewed deliveries produce no signal.
		err = a.Engine.DB.QueryRowContext(ctx, `SELECT t.patient_id FROM test_orders t JOIN bindings b ON b.patient_id=t.patient_id JOIN users u ON u.id=b.guardian_id
   WHERE t.id=? AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian'
   AND EXISTS(SELECT 1 FROM records r WHERE r.patient_id=t.patient_id AND r.kind='test_result' AND r.status='signed' AND json_extract(r.body,'$.testOrderId')=t.id) LIMIT 1`, event.Resource, user.ID).Scan(&patient)
		event.Action = "test.visibility.changed"
	}
	if errors.Is(err, sql.ErrNoRows) {
		return Event{}, false, nil
	}
	if err != nil {
		return Event{}, false, err
	}
	event.Resource = patient
	return event, true, nil
}
