package operations

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
)

// Restore the original unattended booking at the tail of its original day.
// Attendance, intake, payment allocations and cancellation history are preserved.
func (s *Service) restoreAppointment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "appointment.restore", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "appointments", id, in.Version); err != nil {
			return nil, err
		}
		before, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if before["status"] != "cancelled" || before["arrivedAt"] != nil {
			return nil, core.E("conflict", 409)
		}
		var attended int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE appointment_id=?", id).Scan(&attended); err != nil {
			return nil, err
		}
		if attended != 0 {
			return nil, core.E("attendance_cancel_required", 409)
		}
		if err = preventDuplicateFollowupRestore(ctx, tx, id); err != nil {
			return nil, err
		}
		day, _ := before["bookingDay"].(string)
		if day == "" {
			start, _ := before["startAt"].(string)
			at, err := time.Parse(time.RFC3339, start)
			if err != nil {
				return nil, core.E("invalid_date", 409)
			}
			loc, err := time.LoadLocation("Africa/Cairo")
			if err != nil {
				return nil, err
			}
			day = at.In(loc).Format("2006-01-02")
		}
		if _, err = clinicDay(day); err != nil {
			return nil, err
		}
		if err = s.requirePatientBooking(ctx, tx, before["patientId"].(string), day, id); err != nil {
			return nil, err
		}
		// A guardian request sent while this booking was cancelled now holds its
		// day, as it does against a new reception booking.
		policy, err := registrationPolicy(ctx, tx)
		if err != nil {
			return nil, err
		}
		if !policy.AllowMultipleSameDayBookings {
			root, err := canonicalPatient(ctx, tx, before["patientId"].(string))
			if err != nil {
				return nil, err
			}
			if err = requireNoPendingRequestOnDay(ctx, tx, root, day, ""); err != nil {
				return nil, err
			}
		}
		complaint, err := bookingPolicyComplaint(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if err = s.requireReservationPolicy(ctx, tx, appointmentInput{PatientID: before["patientId"].(string), Priority: before["priority"].(string), ChiefComplaint: &complaint}, day, false, true); err != nil {
			return nil, err
		}
		action, err := appointmentHolidayOrigin(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if startText, _ := before["startAt"].(string); startText != "" {
			start, err := timeValue(startText)
			if err != nil {
				return nil, err
			}
			end, err := timeValue(before["endAt"].(string))
			if err != nil {
				return nil, err
			}
			err = s.requireHolidayInterval(ctx, tx, action, start, end)
			if err != nil {
				return nil, err
			}
		} else if err = s.requireHolidayDay(ctx, tx, action, day); err != nil {
			return nil, err
		}
		if err = s.positionLegacyBookings(ctx, tx, day, id); err != nil {
			return nil, err
		}
		if _, err = s.setBookingPosition(ctx, tx, id, day, nil); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE appointments SET status='scheduled',version=version+1 WHERE id=?", id); err != nil {
			return nil, err
		}
		after, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, before["patientId"].(string), map[string]any{"action": "appointment_restore", "appointmentId": id, "before": before, "after": after}); err != nil {
			return nil, err
		}
		return after, nil
	})
}

// A reservation's creator and durable request linkage survive source-label
// edits. Restoring a guardian reservation creates an actual booking again;
// it does not merely submit another guardian request.
func appointmentHolidayOrigin(ctx context.Context, q queryer, id string) (holidays.Action, error) {
	var followup bool
	if err := q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM appointment_followup_requests WHERE appointment_id=?)`, id).Scan(&followup); err != nil {
		return "", err
	}
	if followup {
		return holidays.FollowupBooking, nil
	}
	var guardian bool
	err := q.QueryRowContext(ctx, `SELECT
 EXISTS(SELECT 1 FROM booking_requests r
  JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
  JOIN appointments a ON a.id=r.appointment_id AND a.patient_id=r.patient_id AND a.actor_id=r.guardian_id
  WHERE r.appointment_id=? AND r.status='approved')
 OR EXISTS(SELECT 1 FROM appointments a JOIN users u ON u.id=a.actor_id WHERE a.id=? AND u.portal='guardian')`, id, id).Scan(&guardian)
	if err != nil {
		return "", err
	}
	if guardian {
		return holidays.BookingApproval, nil
	}
	return holidays.ReceptionBooking, nil
}

// Legacy timed bookings have no rank. Give active unattended bookings their
// current display order before appending a restored booking, preserving times.
func (s *Service) positionLegacyBookings(ctx context.Context, tx *sql.Tx, day, restoredID string) error {
	start, err := clinicDay(day)
	if err != nil {
		return err
	}
	next, err := nextClinicDay(start)
	if err != nil {
		return err
	}
	legacy, err := rows(ctx, tx, `SELECT a.id FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE a.status='scheduled' AND a.arrived_at IS NULL AND bp.appointment_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM visits WHERE appointment_id=a.id)
 AND julianday(a.start_at)>=julianday(?) AND julianday(a.start_at)<julianday(?)
 ORDER BY julianday(a.start_at),a.id`, core.Time(start), core.Time(next))
	if err != nil {
		return err
	}
	for _, row := range legacy {
		id := row["id"].(string)
		before, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return err
		}
		if _, err = s.setBookingPosition(ctx, tx, id, day, nil); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE appointments SET version=version+1 WHERE id=?", id); err != nil {
			return err
		}
		after, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return err
		}
		if err = s.history(ctx, tx, before["patientId"].(string), map[string]any{"action": "appointment_position_assigned", "appointmentId": id, "triggerAppointmentId": restoredID, "before": before, "after": after}); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)`, core.ID(), core.ActorFrom(ctx).ID, "appointment.update", id, s.now()); err != nil {
			return err
		}
	}
	return nil
}
