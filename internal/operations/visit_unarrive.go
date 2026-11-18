package operations

import (
	"context"
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// Visit sidecars this command removes itself. Any other row that references
// the visit (room sessions, charges, payments, refunds, records, results...)
// means the attendance already produced history, so it cannot be undone.
var unarriveOwnedVisitTables = map[string]bool{
	"visit_registration":         true,
	"visit_registration_origins": true,
	"visit_doctor_notes":         true,
	"visit_lifecycle":            true,
	"visit_intake_sources":       true,
	"workday_pending_visits":     true,
}

// Undo a booking's attendance recorded by mistake: the untouched waiting visit
// is removed and its booking returns to the same day's booking list.
func (s *Service) unarriveVisit(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.unarrive", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		var patient, status, observations, history, arrivedAt string
		var appointment sql.NullString
		var queueOrder int64
		if err := tx.QueryRowContext(ctx, `SELECT patient_id,status,COALESCE(appointment_id,''),observations,observation_history,COALESCE(arrived_at,''),queue_order FROM visits WHERE id=?`, id).Scan(&patient, &status, &appointment, &observations, &history, &arrivedAt, &queueOrder); err != nil {
			return nil, err
		}
		if status != "waiting" {
			return nil, core.E("visit_not_waiting", 409)
		}
		var origin string
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT origin FROM visit_registration_origins WHERE visit_id=?),'')`, id).Scan(&origin); err != nil {
			return nil, err
		}
		if appointment.String == "" || origin != "booking" {
			return nil, core.E("attendance_not_from_booking", 409)
		}
		if !emptyJSONValue(observations) || !emptyJSONValue(history) {
			return nil, core.E("attendance_revert_blocked", 409)
		}
		if err := visitHasNoDependents(ctx, tx, id); err != nil {
			return nil, err
		}
		day, err := s.queueDay(ctx, tx)
		if err != nil {
			return nil, err
		}
		operatingDay, err := visitOperatingDay(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		var appointmentStatus, bookingDay, start string
		if err = tx.QueryRowContext(ctx, `SELECT a.status,COALESCE(bp.booking_day,''),a.start_at FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.id=?`, appointment.String).Scan(&appointmentStatus, &bookingDay, &start); err != nil {
			return nil, err
		}
		bookingDay, err = appointmentCivilDay(bookingDay, start)
		if err != nil {
			return nil, err
		}
		if operatingDay != day || bookingDay != day {
			return nil, core.E("attendance_day_mismatch", 409)
		}
		if appointmentStatus != "arrived" && appointmentStatus != "no_show" {
			return nil, core.E("appointment_unavailable", 409)
		}
		before, err := appointmentWithPosition(ctx, tx, appointment.String)
		if err != nil {
			return nil, err
		}
		// Keep registration edits made after attendance on the booking.
		var visitType, priority string
		if err = tx.QueryRowContext(ctx, `SELECT visit_type,priority FROM visits WHERE id=?`, id).Scan(&visitType, &priority); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE appointments SET source=COALESCE((SELECT source FROM visit_registration WHERE visit_id=?),source),notes=COALESCE((SELECT notes FROM visit_registration WHERE visit_id=?),notes) WHERE id=?`, id, id, appointment.String); err != nil {
			return nil, err
		}
		var note sql.NullString
		if err = tx.QueryRowContext(ctx, `SELECT (SELECT note FROM visit_doctor_notes WHERE visit_id=?)`, id).Scan(&note); err != nil {
			return nil, err
		}
		if note.Valid {
			if err = saveDoctorNote(ctx, tx, "appointment", appointment.String, &note.String); err != nil {
				return nil, err
			}
		}
		if err = s.removeWaitingQueuePosition(ctx, tx, id); err != nil {
			return nil, err
		}
		for _, table := range []string{"visit_registration", "visit_registration_origins", "visit_doctor_notes", "visit_lifecycle", "visit_intake_sources", "workday_pending_visits"} {
			if _, err = tx.ExecContext(ctx, `DELETE FROM `+table+` WHERE visit_id=?`, id); err != nil {
				return nil, err
			}
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM visits WHERE id=?`, id); err != nil {
			return nil, err
		}
		nextStatus := "scheduled"
		if appointmentStatus == "no_show" {
			nextStatus = appointmentStatus
		}
		if err = s.requirePatientBooking(ctx, tx, patient, day, appointment.String); err != nil {
			return nil, err
		}
		if err = s.positionLegacyBookings(ctx, tx, day, appointment.String); err != nil {
			return nil, err
		}
		if _, err = s.setBookingPosition(ctx, tx, appointment.String, day, nil); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE appointments SET arrived_at=NULL,status=?,visit_type=?,priority=?,version=version+1 WHERE id=?`, nextStatus, visitType, priority, appointment.String); err != nil {
			return nil, err
		}
		after, err := appointmentWithPosition(ctx, tx, appointment.String)
		if err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, patient, map[string]any{"action": "visit_unarrive", "visitId": id, "appointmentId": appointment.String, "arrivedAt": arrivedAt, "queueOrder": queueOrder, "operatingDay": day, "before": before, "after": after}); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)`, core.ID(), core.ActorFrom(ctx).ID, "appointment.update", appointment.String, s.now()); err != nil {
			return nil, err
		}
		return after, nil
	})
}

func emptyJSONValue(raw string) bool {
	switch value := core.DecodeJSON([]byte(raw)).(type) {
	case nil:
		return true
	case map[string]any:
		return len(value) == 0
	case []any:
		return len(value) == 0
	}
	return false
}

// Every table that references visits is checked, including ones added later,
// so an unknown dependency blocks the undo instead of being orphaned.
func visitHasNoDependents(ctx context.Context, tx *sql.Tx, id string) error {
	refs, err := rows(ctx, tx, `SELECT m.name AS tbl,f."from" AS col FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type='table' AND f."table"='visits' ORDER BY m.name,f."from"`)
	if err != nil {
		return err
	}
	for _, ref := range refs {
		table, column := ref["tbl"].(string), ref["col"].(string)
		if unarriveOwnedVisitTables[table] && column == "visit_id" {
			continue
		}
		var used bool
		if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM "`+table+`" WHERE "`+column+`"=?)`, id).Scan(&used); err != nil {
			return err
		}
		if used {
			return core.E("attendance_revert_blocked", 409)
		}
	}
	return nil
}
