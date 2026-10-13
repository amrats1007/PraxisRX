package app

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// projectEvent preserves the immutable outbox entry while giving guardians a
// patient-scoped refresh signal when clinical content becomes hidden. The event
// never includes the protected record/order identifier or its contents.
func (a *App) projectEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, error) {
	if projected, visible, handled, err := a.receptionEvent(ctx, user, actor, event); handled || err != nil {
		return projected, visible, err
	}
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

// receptionEvent gives panel subscribers refresh signals without granting
// detailed clinical, registry, appointment, or financial notification access.
func (a *App) receptionEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, bool, error) {
	if user.Portal != "staff" {
		return event, false, false, nil
	}
	queue := user.Can("queue.read") || user.Can("queue.manage") || user.Can("visits.manage")
	intake := user.Can("visits.intake")
	prefix := func(values ...string) bool {
		for _, value := range values {
			if strings.HasPrefix(event.Action, value) {
				return true
			}
		}
		return false
	}
	changed := func() (Event, bool, bool, error) {
		event.Action = "reception.queue.changed"
		event.Resource = "queue"
		return event, true, true, nil
	}
	if event.Action == "reception.preferences" {
		return event, event.Resource == user.ID, true, nil
	}
	if prefix("room.", "visit.", "queue.") {
		if user.Can("patients.read") {
			return event, false, false, nil
		}
		if queue {
			return changed()
		}
		if intake {
			var n int
			var err error
			if event.Action == "visit.arrive" {
				// Arrival's command/outbox resource is the original patient ID.
				err = a.Engine.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE patient_id=? AND status IN ('waiting','in_room','post_consultation')`, event.Resource).Scan(&n)
			} else {
				err = a.Engine.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE id=? AND (status IN ('waiting','in_room','post_consultation') OR (?='visit.cancel' AND status='cancelled'))`, event.Resource, event.Action).Scan(&n)
			}
			if err != nil {
				return Event{}, false, true, err
			}
			if n > 0 {
				return changed()
			}
		}
		return event, false, true, nil
	}
	if prefix("appointment.") {
		return event, user.Can("patients.read") || user.Can("appointments.manage"), true, nil
	}
	if event.Action == "patient.update" || event.Action == "patient.merge" || event.Action == "patient.guardian_demographics" {
		if actor == user.ID || user.Can("settings.manage") {
			return event, false, false, nil
		}
		identityChanged := func() (Event, bool, bool, error) {
			event.Action = "reception.identity.changed"
			event.Resource = "patients"
			return event, true, true, nil
		}
		if queue || user.Can("appointments.manage") {
			return identityChanged()
		}
		if intake {
			var present bool
			// A source identity can now point at the identity displayed in the panel.
			// Walk only this connected identity family; unrelated patients stay hidden.
			err := a.Engine.DB.QueryRowContext(ctx, `WITH RECURSIVE affected(id,canonical_id) AS (
   SELECT id,canonical_id FROM patients WHERE id=?
   UNION SELECT p.id,p.canonical_id FROM patients p JOIN affected a ON p.id=a.canonical_id OR p.canonical_id=a.id
  ) SELECT EXISTS(SELECT 1 FROM visits v JOIN affected a ON a.id=v.patient_id WHERE v.status IN ('waiting','in_room','post_consultation'))`, event.Resource).Scan(&present)
			if err != nil {
				return Event{}, false, true, err
			}
			if present {
				return identityChanged()
			}
			return event, false, true, nil
		}
	}
	financial := prefix("payment.", "transfer.", "refund.", "charge.", "register.")
	clinical := prefix("record.", "clinical.", "test.")
	financialAllowed := user.Can("payments.record") || user.Can("payments.verify") || user.Can("refunds.approve") || user.Can("refunds.execute")
	clinicalAllowed := user.Can("clinical.read") || (prefix("test.") && user.Can("results.capture"))
	limitedRefresh := (financial && !financialAllowed) || (clinical && !clinicalAllowed)
	if limitedRefresh && queue {
		return changed()
	}
	if limitedRefresh && intake {
		var present bool
		// Every resource lookup is fixed SQL. The selected patient identifiers stay
		// inside the server; only the generic queue refresh reaches this subscriber.
		err := a.Engine.DB.QueryRowContext(ctx, `WITH affected(patient_id) AS (
 SELECT id FROM patients WHERE id=? UNION SELECT patient_id FROM records WHERE id=? UNION SELECT patient_id FROM test_orders WHERE id=?
 UNION SELECT patient_id FROM payments WHERE id=? UNION SELECT patient_id FROM charges WHERE id=? UNION SELECT patient_id FROM payment_reports WHERE id=?
 UNION SELECT p.patient_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=?
 ) SELECT EXISTS(SELECT 1 FROM visits v JOIN affected a ON a.patient_id=v.patient_id WHERE v.status IN ('waiting','in_room','post_consultation'))`,
			event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Resource).Scan(&present)
		if err != nil {
			return Event{}, false, true, err
		}
		if present {
			return changed()
		}
		return event, false, true, nil
	}
	return event, false, false, nil
}
