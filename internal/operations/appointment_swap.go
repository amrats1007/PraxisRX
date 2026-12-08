package operations

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/workday"
)

type appointmentSwapInput struct {
	Version             int64  `json:"version"`
	TargetAppointmentID string `json:"targetAppointmentId"`
	TargetVersion       int64  `json:"targetVersion"`
	Day                 string `json:"day"`
	Reason              string `json:"reason"`
}

type appointmentSwapBooking struct {
	row        map[string]any
	start, end time.Time
	duration   time.Duration
}

// Project both fresh typed rows and decoded cached rows without rewriting the
// immutable command response. Booking visibility alone does not expose quotes.
func projectAppointmentSwap(result any, actor core.Actor) any {
	if receptionFinancialRead(actor) {
		return result
	}
	data, ok := result.(map[string]any)
	if !ok {
		return result
	}
	projected := make(map[string]any, len(data))
	for key, value := range data {
		projected[key] = value
	}
	items := []map[string]any{}
	switch appointments := data["appointments"].(type) {
	case []map[string]any:
		items = appointments
	case []any:
		for _, item := range appointments {
			if row, ok := item.(map[string]any); ok {
				items = append(items, row)
			}
		}
	}
	appointments := make([]map[string]any, 0, len(items))
	for _, row := range items {
		copy := make(map[string]any, len(row))
		for key, value := range row {
			if key != "priceMinor" {
				copy[key] = value
			}
		}
		appointments = append(appointments, copy)
	}
	projected["appointments"] = appointments
	return projected
}

func readSwapBooking(ctx context.Context, tx *sql.Tx, id string, version int64) (appointmentSwapBooking, error) {
	var out appointmentSwapBooking
	row, err := one(ctx, tx, `SELECT * FROM appointments WHERE id=?`, id)
	if err != nil {
		return out, err
	}
	if row["version"].(int64) != version {
		return out, core.E("conflict", 409)
	}
	var attended int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE appointment_id=?`, id).Scan(&attended); err != nil {
		return out, err
	}
	if row["arrivedAt"] != nil || attended > 0 {
		return out, core.E("appointment_already_attended", 409)
	}
	if row["status"] != "scheduled" {
		return out, core.E("appointment_unavailable", 409)
	}
	if _, err = canonicalPatient(ctx, tx, row["patientId"].(string)); err != nil {
		return out, err
	}
	out.row = row
	var positioned int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM appointment_booking_positions WHERE appointment_id=?`, id).Scan(&positioned); err != nil {
		return out, err
	}
	if positioned > 0 {
		return out, core.E("timed_appointment_required", 409)
	}
	if out.start, err = timeValue(row["startAt"].(string)); err != nil {
		return out, err
	}
	if out.end, err = timeValue(row["endAt"].(string)); err != nil {
		return out, err
	}
	out.duration = out.end.Sub(out.start)
	if out.duration <= 0 {
		return out, core.E("invalid_input", 400)
	}
	return out, nil
}

func (s *Service) swapAppointments(w http.ResponseWriter, r *http.Request) {
	var in appointmentSwapInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "appointment.swap", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if !req(in.TargetAppointmentID) || id == in.TargetAppointmentID {
			return nil, core.E("invalid_input", 400)
		}
		if !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if len(in.Reason) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		source, err := readSwapBooking(ctx, tx, id, in.Version)
		if err != nil {
			return nil, err
		}
		target, err := readSwapBooking(ctx, tx, in.TargetAppointmentID, in.TargetVersion)
		if err != nil {
			return nil, err
		}
		c, err := schedule(ctx, tx)
		if err != nil {
			return nil, err
		}
		// Keep each booking's saved duration and quote. Only its start instant is
		// exchanged; schedule edits must not silently reprice a funded booking.
		proposed := []appointmentSwapBooking{source, target}
		proposed[0].start, proposed[1].start = target.start, source.start
		for i := range proposed {
			booking := &proposed[i]
			if _, ok := c.Type(booking.row["visitType"].(string)); !ok {
				return nil, core.E("invalid_visit_type", 400)
			}
			booking.end = booking.start.Add(booking.duration)
			if err = s.requireHolidayInterval(ctx, tx, holidays.Reschedule, booking.start, booking.end); err != nil {
				return nil, err
			}
		}
		updated := []map[string]any{}
		for _, booking := range proposed {
			bookingID := booking.row["id"].(string)
			if _, err = tx.ExecContext(ctx, `UPDATE appointments SET start_at=?,end_at=?,version=version+1 WHERE id=?`, core.Time(booking.start), core.Time(booking.end), bookingID); err != nil {
				return nil, err
			}
			row, err := one(ctx, tx, `SELECT a.*,p.name AS patient_name,`+patientNumberFields+` FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE a.id=?`, bookingID)
			if err != nil {
				return nil, err
			}
			if err = s.history(ctx, tx, booking.row["patientId"].(string), map[string]any{"action": "appointment_swap", "appointmentId": bookingID, "sourceAppointmentId": id, "targetAppointmentId": in.TargetAppointmentID, "day": in.Day, "reason": in.Reason, "before": booking.row, "after": row}); err != nil {
				return nil, err
			}
			updated = append(updated, row)
		}
		// Validate both final dates after the exchange, so a same-family pair
		// and any other existing reservation are checked against final state.
		// A failure rolls back the entire exchange and its history.
		for _, booking := range proposed {
			day := booking.start.In(workday.Location()).Format("2006-01-02")
			complaint, err := bookingPolicyComplaint(ctx, tx, booking.row["id"].(string))
			if err != nil {
				return nil, err
			}
			if err = s.requireReservationPolicy(ctx, tx, appointmentInput{PatientID: booking.row["patientId"].(string), Priority: booking.row["priority"].(string), ChiefComplaint: &complaint}, day, false, true); err != nil {
				return nil, err
			}
			if err = s.requirePatientBooking(ctx, tx, booking.row["patientId"].(string), day, booking.row["id"].(string)); err != nil {
				return nil, err
			}
		}
		// Engine.Command emits the source event. A second invalidation reaches
		// guardians bound only to the target patient, within the same transaction.
		// It carries the command's instant so notifications can tie it to the swap.
		if _, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)`, core.ID(), core.ActorFrom(ctx).ID, "appointment.update", in.TargetAppointmentID, core.Time(s.e.CommandTime(tx))); err != nil {
			return nil, err
		}
		return map[string]any{"appointments": updated}, nil
	})
}
