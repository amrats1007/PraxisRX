package operations

import (
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"net/http"
)

type appointmentUpdateInput struct {
	Version          int64   `json:"version"`
	StartAt          string  `json:"startAt"`
	Day              string  `json:"day,omitempty"`
	BookingOrder     *int64  `json:"bookingOrder,omitempty"`
	VisitType        string  `json:"visitType"`
	Priority         string  `json:"priority"`
	Source           string  `json:"source"`
	Notes            string  `json:"notes"`
	DoctorNote       *string `json:"doctorNote,omitempty"`
	ChiefComplaint   *string `json:"chiefComplaint,omitempty"`
	PaymentMode      *string `json:"paymentMode,omitempty"`
	TransferType     string  `json:"transferType,omitempty"`
	Reason           string  `json:"reason"`
	CapacityOverride bool    `json:"capacityOverride,omitempty"`
}

func (s *Service) updateAppointment(w http.ResponseWriter, r *http.Request) {
	var in appointmentUpdateInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "appointment.update", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		var version int64
		var patient, actor, status string
		var arrived sql.NullString
		err := tx.QueryRowContext(ctx, `SELECT version,patient_id,actor_id,status,arrived_at FROM appointments WHERE id=?`, id).Scan(&version, &patient, &actor, &status, &arrived)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		if version != in.Version {
			return nil, core.E("conflict", 409)
		}
		var attended int
		if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE appointment_id=?`, id).Scan(&attended); err != nil {
			return nil, err
		}
		if arrived.Valid || attended > 0 {
			return nil, core.E("appointment_already_attended", 409)
		}
		if status != "scheduled" && status != "cancelled" {
			return nil, core.E("appointment_unavailable", 409)
		}
		if len(in.Reason) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		var portal string
		if err = tx.QueryRowContext(ctx, `SELECT portal FROM users WHERE id=?`, actor).Scan(&portal); err != nil {
			return nil, err
		}
		old, err := appointmentWithPosition(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		opts := reservationOptions{ExcludeAppointmentID: id, CancelledEdit: status == "cancelled", HolidayAction: holidays.Reschedule}
		opts.RetainedVisitType, _ = old["visitType"].(string)
		oldDay, _ := old["bookingDay"].(string)
		oldStart, _ := old["startAt"].(string)
		if oldDay == "" && oldStart != "" && in.Day != "" && in.StartAt == "" && in.BookingOrder == nil {
			// Reception submits the displayed civil date for legacy timed rows.
			// Keeping that date must retain their time and booking representation.
			day, err := clinicDay(in.Day)
			if err != nil {
				return nil, err
			}
			saved, err := timeValue(oldStart)
			if err != nil {
				return nil, err
			}
			if saved.In(day.Location()).Format("2006-01-02") == in.Day {
				in.Day, in.StartAt = "", oldStart
			}
		}
		sameTypeAndPriority := in.VisitType == old["visitType"] && in.Priority == old["priority"]
		if in.Day != "" && in.Day == oldDay {
			// A daily booking's non-date fields do not assign a new service day.
			// A retained timed interval still needs a guard if its type changes.
			opts.PreserveStartAt = oldStart
			if oldStart == "" || sameTypeAndPriority {
				opts.HolidayAction = ""
				opts.PreserveEndAt, _ = old["endAt"].(string)
			}
		} else if in.Day == "" && oldDay == "" && sameTypeAndPriority {
			proposed, err := timeValue(in.StartAt)
			if err != nil {
				return nil, err
			}
			saved, err := timeValue(oldStart)
			if err != nil {
				return nil, err
			}
			if proposed.Equal(saved) {
				opts.HolidayAction = ""
				opts.PreserveEndAt, _ = old["endAt"].(string)
			}
		}
		result, err := s.reserveTx(ctx, tx, core.Actor{ID: actor, Portal: portal}, appointmentInput{PatientID: patient, StartAt: in.StartAt, Day: in.Day, BookingOrder: in.BookingOrder, VisitType: in.VisitType, Priority: in.Priority, Source: in.Source, Notes: in.Notes, DoctorNote: in.DoctorNote, ChiefComplaint: in.ChiefComplaint, PaymentMode: in.PaymentMode, TransferType: in.TransferType, CapacityOverride: in.CapacityOverride}, opts)
		if err != nil {
			return nil, err
		}
		// Registry history is operational; intake remains in its private table
		// and immutable command receipts rather than this general patient log.
		if err = s.history(ctx, tx, patient, map[string]any{"action": "appointment_update", "appointmentId": id, "reason": in.Reason, "before": old, "after": projectAppointmentComplaint(result, core.Actor{})}); err != nil {
			return nil, err
		}
		return result, nil
	})
}
