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
	return a.projectEventWithApplications(ctx, user, actor, event, nil)
}

func (a *App) projectEventWithApplications(ctx context.Context, user core.Actor, actor string, event Event, applications *sql.NullString) (Event, bool, error) {
	if core.RetiredBusinessCommand(event.Action) {
		return event, false, nil
	}
	if !guardianEventAllowed(user, event.Action) {
		return event, false, nil
	}
	if strings.HasPrefix(event.Action, "conversation.") {
		return a.conversationEvent(user, actor, event)
	}
	if event.Action == "notification.policy.update" {
		// Configuration-change metadata refreshes every open portal. The policy
		// body stays behind the notification administration application's read gate.
		event.Resource = "notifications"
		return event, user.ID != "" && (user.Portal == "staff" || user.Portal == "guardian"), nil
	}
	if event.Action == "messaging.policy.changed" {
		// Administration changed what guardian messaging allows; open
		// conversations refetch their policy through the authorized routes.
		event.Resource = "messages"
		return event, user.ID != "" && (user.Portal == "guardian" || user.Portal == "staff" && core.MessagingLevel(user) >= 1), nil
	}
	if event.Action == "holiday.calendar.changed" {
		event.Resource = "availability"
		return event, user.Portal == "guardian" || (user.Portal == "staff" && core.CanAny(user, core.ReadPermissionEntry(core.HolidayAvailabilityPermissions))), nil
	}
	if event.Action == "workday_rollover" {
		event.Resource = "workday"
		return event, workdayEventAllowed(user), nil
	}
	if user.Portal == "staff" && user.ApplicationLevels != nil {
		return a.managedApplicationEventWithApplications(ctx, user, actor, event, applications)
	}
	if strings.HasPrefix(event.Action, "booking_request.") {
		return a.bookingRequestEvent(ctx, user, actor, event)
	}
	if user.Portal == "guardian" {
		switch event.Action {
		case "record.create", "profile.create", "record.vaccination_history", "record.vaccination_encounter", "external.capture":
			return a.initialGuardianClinicalEvent(ctx, user, actor, event)
		case "appointment.book":
			return a.guardianBookedAppointmentEvent(ctx, user, actor, event)
		}
	}
	if projected, visible, handled, err := a.receptionEvent(ctx, user, actor, event); handled || err != nil {
		return projected, visible, err
	}
	// File readers need collection invalidations for changes made by colleagues.
	// Keep source identifiers private and leave existing author/admin events intact.
	if user.Portal == "staff" && actor != user.ID && !core.CanAny(user, core.ReadPermissionEntry("settings.manage")) {
		action, resource := "", ""
		switch {
		case (event.Action == "patient.create" || event.Action == "patient.update" || event.Action == "patient.guardian_demographics") && user.Can("patients.read"):
			action, resource = "reception.identity.changed", "patients"
		case event.Action == "profile.create" && user.Can("clinical.read"):
			action, resource = "record.changed", "records"
		case (event.Action == "attachment.upload" || event.Action == "attachment.remove") && core.CanAny(user, core.ReadPermissionEntry("clinical.read|results.capture|attachments.upload")):
			action, resource = "attachment.changed", "attachments"
		case (event.Action == "binding.verify" || event.Action == "binding.revoke" || event.Action == "child.request") && core.CanAny(user, core.ReadPermissionEntry("guardians.manage")):
			action, resource = "patient.family.changed", "patients"
		}
		if action != "" {
			event.Action, event.Resource = action, resource
			return event, true, nil
		}
	}
	if user.Portal == "guardian" && (event.Action == "external.correct" || event.Action == "external.attachment") {
		var patient string
		err := a.Engine.DB.QueryRowContext(ctx, `WITH RECURSIVE chain(id,source_id,patient_id,record_id) AS (
 SELECT id,source_id,patient_id,record_id FROM external_results WHERE id=?
 UNION SELECT x.id,x.source_id,x.patient_id,x.record_id FROM external_results x JOIN chain c ON x.id=c.source_id OR x.source_id=c.id
 ) SELECT c.patient_id FROM chain c JOIN records r ON r.id=c.record_id AND r.patient_id=c.patient_id JOIN bindings b ON b.patient_id=c.patient_id JOIN users u ON u.id=b.guardian_id
 WHERE r.status IN ('saved','superseded') AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 LIMIT 1`, event.Resource, user.ID).Scan(&patient)
		if errors.Is(err, sql.ErrNoRows) {
			return Event{}, false, nil
		}
		if err != nil {
			return Event{}, false, err
		}
		event.Action = "external.visibility.changed"
		event.Resource = patient
		return event, true, nil
	}
	if user.Portal != "guardian" || (event.Action != "record.restrict" && event.Action != "test.result" && event.Action != "test.attachment" && event.Action != "test.restrict") {
		return event, a.visibleEvent(ctx, user, actor, event.Action, event.Resource), nil
	}
	var patient string
	var err error
	if event.Action == "record.restrict" {
		var external int
		if err := a.Engine.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM records WHERE id=? AND kind='external_test_result'", event.Resource).Scan(&external); err != nil {
			return Event{}, false, err
		}
		if external == 1 {
			err := a.Engine.DB.QueryRowContext(ctx, `WITH RECURSIVE chain(id,source_id,patient_id,record_id) AS (
   SELECT id,source_id,patient_id,record_id FROM external_results WHERE record_id=?
   UNION SELECT x.id,x.source_id,x.patient_id,x.record_id FROM external_results x JOIN chain c ON x.source_id=c.id OR c.source_id=x.id
   ) SELECT c.patient_id FROM chain c JOIN records r ON r.id=c.record_id AND r.patient_id=c.patient_id JOIN bindings b ON b.patient_id=c.patient_id JOIN users u ON u.id=b.guardian_id WHERE r.status IN ('saved','superseded') AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 LIMIT 1`, event.Resource, user.ID).Scan(&patient)
			if errors.Is(err, sql.ErrNoRows) {
				return Event{}, false, nil
			}
			if err != nil {
				return Event{}, false, err
			}
			event.Action = "record.visibility.changed"
			event.Resource = patient
			return event, true, nil
		}
		// Restricting an ancestor also hides any saved descendant, even if that
		// ancestor is now superseded and no longer directly visible.
		err = a.Engine.DB.QueryRowContext(ctx, `WITH RECURSIVE affected(id,patient_id,status) AS (
   SELECT id,patient_id,status FROM records WHERE id=?
   UNION SELECT r.id,r.patient_id,r.status FROM records r JOIN affected parent ON r.source_id=parent.id
  ) SELECT r.patient_id FROM affected r JOIN bindings b ON b.patient_id=r.patient_id JOIN users u ON u.id=b.guardian_id
  WHERE r.status IN ('saved','superseded') AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian' LIMIT 1`, event.Resource, user.ID).Scan(&patient)
		event.Action = "record.visibility.changed"
	} else {
		// Saved result changes refresh the bound patient without disclosing result IDs.
		err = a.Engine.DB.QueryRowContext(ctx, `SELECT t.patient_id FROM test_orders t JOIN bindings b ON b.patient_id=t.patient_id JOIN users u ON u.id=b.guardian_id
   WHERE t.id=? AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian'
   AND EXISTS(SELECT 1 FROM records r WHERE r.patient_id=t.patient_id AND r.kind='test_result' AND r.status IN ('saved','superseded') AND json_extract(r.body,'$.testOrderId')=t.id) LIMIT 1`, event.Resource, user.ID).Scan(&patient)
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

// A workday invalidation contains no visit, patient or configuration identifiers.
// Operational staff need it even when they cannot read administration settings.
func workdayEventAllowed(user core.Actor) bool {
	return user.Portal == "staff" && core.CanAny(user, core.ReadPermissionEntry("queue.read|queue.manage|visits.manage|visits.intake|appointments.manage|clinical.read|patients.read|settings.manage|reports.read|results.capture"))
}

// Initial save commands use the original patient as their event resource. Their
// immutable receipt identifies the newly saved row; an unrelated older public
// row must never qualify a private save for a guardian notification.
func (a *App) initialGuardianClinicalEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, error) {
	rows, err := a.Engine.DB.QueryContext(ctx, `SELECT response FROM commands WHERE actor_id=? AND action=? AND resource=? AND created_at=? LIMIT 2`, actor, event.Action, event.Resource, event.CreatedAt)
	if err != nil {
		return Event{}, false, err
	}
	responses := []string{}
	for rows.Next() {
		var response string
		if err = rows.Scan(&response); err != nil {
			rows.Close()
			return Event{}, false, err
		}
		responses = append(responses, response)
	}
	err = rows.Err()
	rows.Close()
	if err != nil || len(responses) != 1 {
		return Event{}, false, err
	}
	response, _ := core.DecodeJSON([]byte(responses[0])).(map[string]any)
	ids := []string{}
	external := event.Action == "external.capture"
	if external {
		id, _ := response["recordId"].(string)
		ids = append(ids, id)
	} else if event.Action == "record.vaccination_encounter" {
		part, _ := response["history"].(map[string]any)
		id, _ := part["id"].(string)
		ids = append(ids, id)
	} else {
		id, _ := response["id"].(string)
		ids = append(ids, id)
	}
	for _, id := range ids {
		var patient string
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT patient_id FROM records WHERE id=? AND status='saved' AND created_by=?`, id, actor).Scan(&patient)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return Event{}, false, err
		}
		if patient != event.Resource {
			continue
		}
		if err := a.fileScope(ctx, a.Engine.DB, user, patient, id, "", actor, false); err != nil {
			var denied *core.Error
			if errors.As(err, &denied) && (denied.Status == 403 || denied.Status == 404) {
				continue
			}
			return Event{}, false, err
		}
		event.Action = "record.visibility.changed"
		if external {
			event.Action = "external.visibility.changed"
		}
		event.Resource = patient
		return event, true, nil
	}
	return Event{}, false, nil
}

// Booking's immutable resource is the selected patient, because the appointment
// ID is generated inside the command. Its receipt names the appointment; only
// guardians with a verified binding to that appointment's patient see it.
func (a *App) guardianBookedAppointmentEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, error) {
	var response string
	err := a.Engine.DB.QueryRowContext(ctx, `SELECT response FROM commands WHERE actor_id=? AND action=? AND resource=? AND created_at=? LIMIT 1`, actor, event.Action, event.Resource, event.CreatedAt).Scan(&response)
	if errors.Is(err, sql.ErrNoRows) {
		return Event{}, false, nil
	}
	if err != nil {
		return Event{}, false, err
	}
	receipt, _ := core.DecodeJSON([]byte(response)).(map[string]any)
	appointment, _ := receipt["id"].(string)
	if appointment == "" {
		return Event{}, false, nil
	}
	var bound bool
	err = a.Engine.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM appointments ap JOIN bindings b ON b.patient_id=ap.patient_id JOIN users u ON u.id=b.guardian_id
 WHERE ap.id=? AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian')`, appointment, user.ID).Scan(&bound)
	if err != nil || !bound {
		return Event{}, false, err
	}
	event.Resource = appointment
	return event, true, nil
}

// receptionEvent gives panel subscribers refresh signals without granting
// detailed clinical, registry, appointment, or financial notification access.
func (a *App) receptionEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, bool, error) {
	if user.Portal != "staff" {
		return event, false, false, nil
	}
	queue := user.Can("queue.read") || core.CanAny(user, core.ReadPermissionEntry("queue.manage")) || core.CanAny(user, core.ReadPermissionEntry("visits.manage"))
	intake := core.CanAny(user, core.ReadPermissionEntry("visits.intake"))
	booking := core.CanAny(user, core.ReadPermissionEntry("appointments.manage|appointments.review"))
	followupsChanged := func() (Event, bool, bool, error) {
		event.Action, event.Resource = "reception.followups.changed", "followups"
		return event, true, true, nil
	}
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
	// Report readers get a coarse refresh, never payment/visit identifiers that
	// their operational grants do not already expose.
	if user.Can("reports.read") {
		financialRead := core.CanAny(user, core.ReadPermissionEntry("payments.record|refunds.approve|refunds.execute"))
		identityChange := event.Action == "patient.create" || event.Action == "patient.update" || event.Action == "patient.merge" || event.Action == "patient.guardian_demographics"
		if (prefix("payment.", "refund.", "charge.", "register.") && !financialRead) ||
			(prefix("visit.", "room.", "queue.") && !user.Can("patients.read") && !user.Can("clinical.read")) ||
			(prefix("appointment.") && !user.Can("patients.read") && !core.CanAny(user, core.ReadPermissionEntry("appointments.manage"))) ||
			(identityChange && !user.Can("patients.read")) {
			event.Action, event.Resource = "reports.collections.changed", "collections"
			return event, true, true, nil
		}
	}
	if event.Action == "reception.preferences" {
		return event, event.Resource == user.ID, true, nil
	}
	if event.Action == "settings.update" && event.Resource == "schedule" &&
		!core.CanAny(user, core.ReadPermissionEntry("settings.manage")) && core.CanAny(user, "clinical.read|clinical.write|clinical.create") {
		// Doctors need the public visit catalog refreshed without settings access.
		event.Action, event.Resource = "clinic.visit-types.changed", "visit-types"
		return event, true, true, nil
	}
	if event.Action == "settings.update" && event.Resource == "registrationSources" &&
		!core.CanAny(user, core.ReadPermissionEntry("settings.manage")) && (queue || intake || booking || user.Can("patients.read") || user.Can("clinical.read") || user.Can("reports.read")) {
		event.Action, event.Resource = "registration.sources.changed", "sources"
		return event, true, true, nil
	}
	if event.Action == "settings.update" && event.Resource == "vitals" &&
		!core.CanAny(user, core.ReadPermissionEntry("settings.manage")) && (queue || intake) {
		// Reception needs fresh admission eligibility without access to settings.
		return changed()
	}
	if prefix("room.", "visit.", "queue.") {
		if user.Can("patients.read") {
			return event, false, false, nil
		}
		if user.Can("clinical.read") {
			event.Action, event.Resource = "visit.changed", "visits"
			return event, true, true, nil
		}
		if queue {
			return changed()
		}
		if booking {
			return followupsChanged()
		}
		if intake {
			var present bool
			var err error
			if event.Action == "visit.arrive" {
				// Arrival's immutable patient-scoped resource is the submitted
				// source/canonical selection, which can differ from the visit anchor.
				present, err = a.receptionFamilyPresent(ctx, event.Resource)
			} else {
				err = a.Engine.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM visits WHERE id=? AND (status IN ('waiting','in_room','post_consultation') OR (?='visit.cancel' AND status='cancelled')))`, event.Resource, event.Action).Scan(&present)
			}
			if err != nil {
				return Event{}, false, true, err
			}
			if present {
				return changed()
			}
		}
		return event, false, true, nil
	}
	if prefix("appointment.") {
		if user.Can("patients.read") || core.CanAny(user, core.ReadPermissionEntry("appointments.manage")) {
			return event, true, true, nil
		}
		if booking {
			return followupsChanged()
		}
		if queue {
			switch event.Action {
			case "appointment.book", "appointment.update", "appointment.swap", "appointment.reorder", "appointment.cancel", "appointment.no_show", "appointment.funding", "appointment.restore":
				// Coarse invalidation also covers removal when today's appointment
				// moves to a future date, without exposing any appointment metadata.
				return changed()
			}
		}
		return event, false, true, nil
	}
	if event.Action == "patient.update" || event.Action == "patient.merge" || event.Action == "patient.guardian_demographics" {
		if event.Action == "patient.merge" && !queue && !intake && !user.Can("patients.read") && actor != user.ID && !core.CanAny(user, core.ReadPermissionEntry("settings.manage")) {
			for _, permission := range []string{"appointments.manage", "appointments.review", "clinical.read", "results.capture", "attachments.upload", "payments.record", "refunds.request", "refunds.approve", "refunds.execute", "guardians.manage"} {
				if core.CanAny(user, core.ReadPermissionEntry(permission)) {
					event.Action = "patient.family.changed"
					event.Resource = "patients"
					return event, true, true, nil
				}
			}
		}
		if actor == user.ID || core.CanAny(user, core.ReadPermissionEntry("settings.manage")) {
			return event, false, false, nil
		}
		identityChanged := func() (Event, bool, bool, error) {
			event.Action = "reception.identity.changed"
			event.Resource = "patients"
			return event, true, true, nil
		}
		if queue || booking {
			return identityChanged()
		}
		if intake {
			present, err := a.receptionFamilyPresent(ctx, event.Resource)
			if err != nil {
				return Event{}, false, true, err
			}
			if present {
				return identityChanged()
			}
			return event, false, true, nil
		}
	}
	financial := prefix("payment.", "refund.", "charge.", "register.")
	clinical := prefix("record.", "clinical.", "test.", "external.")
	financialAllowed := core.CanAny(user, core.ReadPermissionEntry("payments.record|refunds.approve|refunds.execute"))
	clinicalAllowed := user.Can("clinical.read") || ((prefix("test.", "external.")) && core.CanAny(user, core.ReadPermissionEntry("results.capture")))
	limitedRefresh := (financial && !financialAllowed) || (clinical && !clinicalAllowed)
	if limitedRefresh && clinical && booking && !queue {
		return followupsChanged()
	}
	if limitedRefresh && queue {
		return changed()
	}
	if limitedRefresh && intake {
		var present bool
		// Every resource lookup is fixed SQL. The selected patient identifiers stay
		// inside the server; only the generic queue refresh reaches this subscriber.
		err := a.Engine.DB.QueryRowContext(ctx, `WITH affected(patient_id) AS (
 SELECT id FROM patients WHERE id=? UNION SELECT patient_id FROM records WHERE id=? UNION SELECT patient_id FROM test_orders WHERE id=? UNION SELECT patient_id FROM external_results WHERE id=?
 UNION SELECT patient_id FROM payments WHERE id=? UNION SELECT patient_id FROM charges WHERE id=? UNION SELECT patient_id FROM payment_reports WHERE id=?
 UNION SELECT p.patient_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=?
 UNION SELECT patient_id FROM visits WHERE id=? AND ?='refund.visit.request'
 UNION SELECT patient_id FROM reception_refunds WHERE scope_id=? AND ?='refund.reception.execute'
 ) SELECT EXISTS(SELECT 1 FROM visits v JOIN affected a ON a.patient_id=v.patient_id WHERE v.status IN ('waiting','in_room','post_consultation'))`,
			event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Resource, event.Action, event.Resource, event.Action).Scan(&present)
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

// UNION terminates even malformed cycles. Only the connected operational family
// is considered; the caller emits a generic refresh, never clinical identifiers.
func (a *App) receptionFamilyPresent(ctx context.Context, patient string) (bool, error) {
	var present bool
	err := a.Engine.DB.QueryRowContext(ctx, `WITH RECURSIVE affected(id,canonical_id) AS (
 SELECT id,canonical_id FROM patients WHERE id=?
 UNION SELECT p.id,p.canonical_id FROM patients p JOIN affected a ON p.id=a.canonical_id OR p.canonical_id=a.id
 ) SELECT EXISTS(SELECT 1 FROM visits v JOIN affected a ON a.id=v.patient_id WHERE v.status IN ('waiting','in_room','post_consultation'))`, patient).Scan(&present)
	return present, err
}

// Creation's immutable Command resource is the originally selected patient,
// because the request ID is generated only inside the fresh callback. Emit a
// collection refresh, never interpret that patient ID as a request identity.
// Decision events use the actual request ID. Approval also refreshes desk
// subscribers through projections within their existing appointment/queue scope.
func (a *App) bookingRequestEvent(ctx context.Context, user core.Actor, actor string, event Event) (Event, bool, error) {
	if user.Portal == "staff" {
		if core.CanAny(user, "appointments.review|appointments.read") {
			if event.Action == "booking_request.create" {
				event.Action = "booking_request.changed"
				event.Resource = "requests"
			}
			return event, true, nil
		}
		if event.Action != "booking_request.approve" {
			return Event{}, false, nil
		}
		var appointment string
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT r.appointment_id FROM booking_requests r
         JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
         JOIN appointments ap ON ap.id=r.appointment_id AND ap.patient_id=r.patient_id AND ap.actor_id=r.guardian_id AND ap.source='guardian'
         WHERE r.id=? AND r.status='approved'`, event.Resource).Scan(&appointment)
		if errors.Is(err, sql.ErrNoRows) {
			return Event{}, false, nil
		}
		if err != nil {
			return Event{}, false, err
		}
		if core.CanAny(user, core.ReadPermissionEntry("appointments.manage")) || user.Can("patients.read") {
			event.Action = "appointment.book"
			event.Resource = appointment
			return event, true, nil
		}
		if user.Can("queue.read") || core.CanAny(user, core.ReadPermissionEntry("queue.manage")) || core.CanAny(user, core.ReadPermissionEntry("visits.manage")) {
			event.Action = "reception.queue.changed"
			event.Resource = "queue"
			return event, true, nil
		}
		return Event{}, false, nil
	}
	if user.Portal != "guardian" {
		return Event{}, false, nil
	}
	var bound int
	if event.Action == "booking_request.create" {
		if actor != user.ID {
			return Event{}, false, nil
		}
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM bindings b JOIN users u ON u.id=b.guardian_id
         WHERE b.patient_id=? AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian'`, event.Resource, user.ID).Scan(&bound)
		if err != nil {
			return Event{}, false, err
		}
		event.Action = "booking_request.changed"
	} else {
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM booking_requests r
         JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
         JOIN bindings b ON b.patient_id=r.patient_id AND b.guardian_id=r.guardian_id JOIN users u ON u.id=r.guardian_id
         WHERE r.id=? AND r.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1 AND u.portal='guardian'`, event.Resource, user.ID).Scan(&bound)
		if err != nil {
			return Event{}, false, err
		}
	}
	if bound != 1 {
		return Event{}, false, nil
	}
	acknowledged, err := a.Auth.GuardianPoliciesAcknowledged(ctx, user.ID)
	if err != nil || !acknowledged {
		return Event{}, false, err
	}
	return event, true, nil
}
