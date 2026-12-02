package operations

import (
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/workday"
)

type bookingRequestUpdateInput struct {
	bookingRequestInput
	Version int64 `json:"version"`
}

func (s *Service) updateBookingRequest(w http.ResponseWriter, r *http.Request) {
	var in bookingRequestUpdateInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.Version < 1 || in.PatientID != "" || len(in.TestResults) > maxBookingExternalResults {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	s.bookingRequestCommand(w, r, "booking_request.update", id, in, func(tx *sql.Tx) (any, error) {
		now := s.operationTime(tx)
		request, err := s.bookingRequest(ctx, tx, id, now)
		if err != nil {
			return nil, err
		}
		if request.Version != in.Version {
			return nil, core.E("conflict", 409)
		}
		if request.EffectiveStatus != "pending" {
			return nil, core.E("booking_request_not_pending", 409)
		}
		input := in.bookingRequestInput
		input.PatientID = request.PatientID
		originalStart, err := timeValue(request.StartAt)
		if err != nil {
			return nil, err
		}
		location := workday.Location()
		keepDay := in.Day == originalStart.In(location).Format("2006-01-02")
		start, err := s.validateBookingRequest(ctx, tx, input, keepDay)
		if err != nil {
			return nil, err
		}
		policy, err := registrationPolicy(ctx, tx)
		if err != nil {
			return nil, err
		}
		if err = s.requireGuardianReservationPolicy(ctx, tx, appointmentInput{PatientID: input.PatientID, Priority: in.Priority, ChiefComplaint: &in.ChiefComplaint}, in.Day, true); err != nil {
			return nil, err
		}
		if !policy.AllowMultipleSameDayBookings {
			if err = requireNoPendingRequestSameDay(ctx, tx, input.PatientID, in.Day, id); err != nil {
				return nil, err
			}
		}
		dayOnly := true
		if keepDay {
			start, dayOnly = originalStart, request.DayOnly
		}
		stamp := s.now()
		result, err := tx.ExecContext(ctx, `UPDATE booking_requests SET start_at=?,day_only=?,visit_type=?,priority=?,chief_complaint=?,notes=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status='pending'`, core.Time(start), dayOnly, in.VisitType, in.Priority, in.ChiefComplaint, in.Notes, stamp, id, in.Version)
		if err != nil {
			return nil, err
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			if err != nil {
				return nil, err
			}
			return nil, core.E("conflict", 409)
		}
		if in.TestResults != nil {
			results, err := cleanBookingExternalResults(ctx, tx, in.TestResults, now.In(location).Format("2006-01-02"), request.TestResults)
			if err != nil {
				return nil, err
			}
			if err = replaceBookingExternalResults(ctx, tx, request, stamp, results); err != nil {
				return nil, err
			}
		}
		if err = s.bookingRequestHistory(ctx, tx, id, request.GuardianID); err != nil {
			return nil, err
		}
		return s.bookingRequest(ctx, tx, id, now)
	})
}
