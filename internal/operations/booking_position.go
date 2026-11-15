package operations

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

const maxBookingOrder int64 = 100000
const bookingPositionFields = `bp.booking_day AS booking_day,bp.booking_order AS booking_order` + appointmentPaymentFields
const bookingPositionJoin = ` LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id`

// Position dates take precedence over original timestamps. Both arms use a
// date index, keeping today's reads independent of the appointment archive.
const bookingDayAppointmentIDsSQL = `(SELECT appointment_id FROM appointment_booking_positions WHERE booking_day=?
 UNION SELECT legacy.id FROM appointments legacy WHERE substr(legacy.start_at,1,19)>=substr(?,1,19) AND substr(legacy.start_at,1,19)<substr(?,1,19)
 AND NOT EXISTS(SELECT 1 FROM appointment_booking_positions bp_legacy WHERE bp_legacy.appointment_id=legacy.id))`

func nextBookingOrder(ctx context.Context, q queryer, day, exclude string) (int64, error) {
	var next int64
	err := q.QueryRowContext(ctx, `SELECT COALESCE(MAX(booking_order),0)+1 FROM appointment_booking_positions WHERE booking_day=? AND active=1 AND appointment_id<>?`, day, exclude).Scan(&next)
	if err == nil && next > maxBookingOrder {
		err = core.E("invalid_input", 400)
	}
	return next, err
}

func (s *Service) bookingPosition(w http.ResponseWriter, r *http.Request) {
	day := r.URL.Query().Get("day")
	var err error
	if day == "" {
		day, err = s.calendarDay()
	}
	if err == nil {
		_, err = clinicDay(day)
	}
	var next int64
	if err == nil {
		next, err = nextBookingOrder(r.Context(), s.e.DB, day, "")
	}
	core.Handle(w, r, map[string]any{"day": day, "nextBookingOrder": next}, err)
}

func appointmentWithPosition(ctx context.Context, q queryer, id string) (map[string]any, error) {
	row, err := one(ctx, q, `SELECT a.*,`+bookingPositionFields+`,p.name AS patient_name,`+patientNumberFields+` FROM appointments a JOIN patients p ON p.id=a.patient_id`+bookingPositionJoin+` WHERE a.id=?`, id)
	if err == nil {
		err = addAppointmentDoctorNotes(ctx, q, core.ActorFrom(ctx), []map[string]any{row})
	}
	return row, err
}

// Each shifted reservation gets its own version, operational history and
// invalidation. Its saved quote, identity, timestamps and intake are untouched.
func (s *Service) shiftBookingPositions(ctx context.Context, tx *sql.Tx, day, exclude string, low, high, delta int64) ([]string, error) {
	order := "booking_order DESC"
	if delta < 0 {
		order = "booking_order ASC"
	}
	list, err := rows(ctx, tx, `SELECT appointment_id,booking_order FROM appointment_booking_positions WHERE active=1 AND booking_day=? AND appointment_id<>? AND booking_order>=? AND booking_order<=? ORDER BY `+order, day, exclude, low, high)
	if err != nil {
		return nil, err
	}
	affected := []string{}
	for _, position := range list {
		id := position["appointmentId"].(string)
		next := position["bookingOrder"].(int64) + delta
		if next < 1 || next > maxBookingOrder {
			return nil, core.E("invalid_input", 400)
		}
		before, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE appointment_booking_positions SET booking_order=? WHERE appointment_id=?`, next, id); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE appointments SET version=version+1 WHERE id=?`, id); err != nil {
			return nil, err
		}
		after, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, before["patientId"].(string), map[string]any{"action": "appointment_position_shift", "appointmentId": id, "triggerAppointmentId": exclude, "day": day, "before": before, "after": after}); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)`, core.ID(), core.ActorFrom(ctx).ID, "appointment.update", id, s.now()); err != nil {
			return nil, err
		}
		affected = append(affected, id)
	}
	return affected, nil
}

// An omitted rank preserves a same-day edit; a new day appends atomically.
// Moving to another day preserves the other day's positions until departure.
func (s *Service) setBookingPosition(ctx context.Context, tx *sql.Tx, id, day string, requested *int64) ([]string, error) {
	var oldDay string
	var oldOrder int64
	var active bool
	err := tx.QueryRowContext(ctx, `SELECT booking_day,booking_order,active FROM appointment_booking_positions WHERE appointment_id=?`, id).Scan(&oldDay, &oldOrder, &active)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if day == "" {
		_, err = tx.ExecContext(ctx, `DELETE FROM appointment_booking_positions WHERE appointment_id=?`, id)
		return nil, err
	}
	var rank int64
	if requested != nil {
		rank = *requested
	} else if exists && active && oldDay == day {
		rank = oldOrder
	} else {
		rank, err = nextBookingOrder(ctx, tx, day, id)
		if err != nil {
			return nil, err
		}
	}
	if rank < 1 || rank > maxBookingOrder {
		return nil, core.E("invalid_input", 400)
	}
	if exists && active && oldDay == day && oldOrder == rank {
		return []string{}, nil
	}
	if requested != nil {
		policy, err := registrationPolicy(ctx, tx)
		if err != nil {
			return nil, err
		}
		if policy.DisableReorder {
			if exists && active && oldDay == day {
				return nil, core.E("registration_action_disabled", 409)
			}
			next, err := nextBookingOrder(ctx, tx, day, id)
			if err != nil {
				return nil, err
			}
			if rank < next {
				return nil, core.E("registration_action_disabled", 409)
			}
		}
	}
	if _, err = tx.ExecContext(ctx, `UPDATE appointment_booking_positions SET active=0 WHERE appointment_id=?`, id); err != nil {
		return nil, err
	}
	low, high, delta := rank, maxBookingOrder, int64(1)
	if exists && active && oldDay == day {
		if rank < oldOrder {
			high = oldOrder - 1
		} else {
			low, high, delta = oldOrder+1, rank, -1
		}
	}
	affected, err := s.shiftBookingPositions(ctx, tx, day, id, low, high, delta)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) VALUES(?,?,?,1) ON CONFLICT(appointment_id) DO UPDATE SET booking_day=excluded.booking_day,booking_order=excluded.booking_order,active=1`, id, day, rank)
	return affected, err
}

// Cancellation or attendance retires the original position and closes gaps in
// the remaining day. Retired positions stay available as historical metadata.
func (s *Service) deactivateBookingPosition(ctx context.Context, tx *sql.Tx, id string) error {
	var day string
	err := tx.QueryRowContext(ctx, `SELECT booking_day FROM appointment_booking_positions WHERE appointment_id=? AND active=1`, id).Scan(&day)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE appointment_booking_positions SET active=0 WHERE appointment_id=?`, id); err != nil {
		return err
	}
	list, err := rows(ctx, tx, `SELECT booking_order FROM appointment_booking_positions WHERE booking_day=? AND active=1 ORDER BY booking_order,appointment_id`, day)
	if err != nil {
		return err
	}
	for i, position := range list {
		old, rank := position["bookingOrder"].(int64), int64(i+1)
		if old != rank {
			if _, err = s.shiftBookingPositions(ctx, tx, day, id, old, old, rank-old); err != nil {
				return err
			}
		}
	}
	return nil
}

type appointmentReorderInput struct {
	Version             int64  `json:"version"`
	TargetAppointmentID string `json:"targetAppointmentId"`
	TargetVersion       int64  `json:"targetVersion"`
	Day                 string `json:"day"`
	Placement           string `json:"placement"`
	Reason              string `json:"reason"`
}

func reorderableBooking(ctx context.Context, tx *sql.Tx, id string, version int64, day string) (map[string]any, error) {
	row, err := appointmentWithPosition(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	if row["version"] != version {
		return nil, core.E("conflict", 409)
	}
	if row["bookingDay"] == nil || row["bookingOrder"] == nil {
		return nil, core.E("booking_position_required", 409)
	}
	if row["bookingDay"] != day {
		return nil, core.E("appointment_day_mismatch", 409)
	}
	var attended int
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE appointment_id=?`, id).Scan(&attended); err != nil {
		return nil, err
	}
	if row["arrivedAt"] != nil || attended > 0 {
		return nil, core.E("appointment_already_attended", 409)
	}
	if row["status"] != "scheduled" {
		return nil, core.E("appointment_unavailable", 409)
	}
	if _, err = canonicalPatient(ctx, tx, row["patientId"].(string)); err != nil {
		return nil, err
	}
	return row, nil
}

func (s *Service) reorderAppointments(w http.ResponseWriter, r *http.Request) {
	var in appointmentReorderInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "appointment.reorder", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if id == in.TargetAppointmentID || !req(in.TargetAppointmentID) || (in.Placement != "before" && in.Placement != "after") || len(in.Reason) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		if !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if _, err := clinicDay(in.Day); err != nil {
			return nil, err
		}
		source, err := reorderableBooking(ctx, tx, id, in.Version, in.Day)
		if err != nil {
			return nil, err
		}
		target, err := reorderableBooking(ctx, tx, in.TargetAppointmentID, in.TargetVersion, in.Day)
		if err != nil {
			return nil, err
		}
		from, to := source["bookingOrder"].(int64), target["bookingOrder"].(int64)
		if in.Placement == "before" && from < to {
			to--
		}
		if in.Placement == "after" && from > to {
			to++
		}
		affected, err := s.setBookingPosition(ctx, tx, id, in.Day, &to)
		if err != nil {
			return nil, err
		}
		if from != to {
			if _, err = tx.ExecContext(ctx, `UPDATE appointments SET version=version+1 WHERE id=?`, id); err != nil {
				return nil, err
			}
		}
		after, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, source["patientId"].(string), map[string]any{"action": "appointment_reorder", "appointmentId": id, "targetAppointmentId": in.TargetAppointmentID, "day": in.Day, "placement": in.Placement, "reason": in.Reason, "before": source, "after": after}); err != nil {
			return nil, err
		}
		updated := []map[string]any{after}
		ids := []string{id}
		for _, changed := range affected {
			row, err := appointmentWithPosition(ctx, tx, changed)
			if err != nil {
				return nil, err
			}
			updated = append(updated, row)
			ids = append(ids, changed)
		}
		return map[string]any{"appointments": updated, "affectedAppointmentIds": ids}, nil
	})
}
