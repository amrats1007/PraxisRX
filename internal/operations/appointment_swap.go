package operations

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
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
		day, err := clinicDay(in.Day)
		if err != nil {
			return nil, err
		}
		source, err := readSwapBooking(ctx, tx, id, in.Version)
		if err != nil {
			return nil, err
		}
		target, err := readSwapBooking(ctx, tx, in.TargetAppointmentID, in.TargetVersion)
		if err != nil {
			return nil, err
		}
		if source.start.In(day.Location()).Format("2006-01-02") != in.Day || target.start.In(day.Location()).Format("2006-01-02") != in.Day {
			return nil, core.E("appointment_day_mismatch", 409)
		}
		c, err := schedule(ctx, tx)
		if err != nil {
			return nil, err
		}
		// Keep each booking's saved duration and quote. Only its start instant is
		// exchanged; schedule edits must not silently reprice a funded booking.
		proposed := []appointmentSwapBooking{source, target}
		proposed[0].start, proposed[1].start = target.start, source.start
		now := s.e.Now()
		for i := range proposed {
			booking := &proposed[i]
			if _, ok := c.Type(booking.row["visitType"].(string)); !ok {
				return nil, core.E("invalid_visit_type", 400)
			}
			booking.end = booking.start.Add(booking.duration)
			local := booking.start.In(day.Location())
			if local.Minute()%5 != 0 || local.Second() != 0 || local.Nanosecond() != 0 {
				return nil, core.E("slot_grid", 400)
			}
			open, close, enabled := window(c, local)
			if !enabled || booking.start.Before(open) || booking.end.After(close) {
				return nil, core.E("clinic_closed", 409)
			}
			if booking.start.Before(now) {
				return nil, core.E("past_appointment", 400)
			}
		}
		if proposed[0].start.Before(proposed[1].end) && proposed[0].end.After(proposed[1].start) {
			return nil, core.E("slot_unavailable", 409)
		}
		first, last := proposed[0].start, proposed[0].end
		for _, booking := range proposed[1:] {
			if booking.start.Before(first) {
				first = booking.start
			}
			if booking.end.After(last) {
				last = booking.end
			}
		}
		reservations, err := rows(ctx, tx, `SELECT start_at,end_at FROM appointments WHERE id NOT IN (?,?) AND status<>'cancelled' AND julianday(end_at)>julianday(?) AND julianday(start_at)<julianday(?)`, id, in.TargetAppointmentID, core.Time(first), core.Time(last))
		if err != nil {
			return nil, err
		}
		for _, reservation := range reservations {
			start, err := timeValue(reservation["startAt"].(string))
			if err != nil {
				return nil, err
			}
			end, err := timeValue(reservation["endAt"].(string))
			if err != nil {
				return nil, err
			}
			for _, booking := range proposed {
				if booking.start.Before(end) && booking.end.After(start) {
					return nil, core.E("slot_unavailable", 409)
				}
			}
		}
		// Both bookings stay on the same Cairo day with the same type, priority
		// and origin. Daily/type/guardian quota counts therefore cannot increase,
		// including a day that is already at its configured capacity.
		updated := []map[string]any{}
		for _, booking := range proposed {
			bookingID := booking.row["id"].(string)
			if _, err = tx.ExecContext(ctx, `UPDATE appointments SET start_at=?,end_at=?,version=version+1 WHERE id=?`, core.Time(booking.start), core.Time(booking.end), bookingID); err != nil {
				return nil, err
			}
			row, err := one(ctx, tx, `SELECT a.*,p.name AS patient_name FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE a.id=?`, bookingID)
			if err != nil {
				return nil, err
			}
			if err = s.history(ctx, tx, booking.row["patientId"].(string), map[string]any{"action": "appointment_swap", "appointmentId": bookingID, "sourceAppointmentId": id, "targetAppointmentId": in.TargetAppointmentID, "day": in.Day, "reason": in.Reason, "before": booking.row, "after": row}); err != nil {
				return nil, err
			}
			updated = append(updated, row)
		}
		// Engine.Command emits the source event. A second invalidation reaches
		// guardians bound only to the target patient, within the same transaction.
		if _, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)`, core.ID(), core.ActorFrom(ctx).ID, "appointment.update", in.TargetAppointmentID, s.now()); err != nil {
			return nil, err
		}
		return map[string]any{"appointments": updated}, nil
	})
}
