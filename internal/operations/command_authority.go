package operations

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

func authorizeGuardianCommand(ctx context.Context, q queryer, a core.Actor, action, resource string) error {
	patient := resource
	switch action {
	case "appointment.book", "patient.guardian_demographics", "booking_request.create":
	case "booking_request.cancel", "booking_request.update":
		if err := q.QueryRowContext(ctx, "SELECT patient_id FROM booking_requests WHERE id=? AND guardian_id=?", resource, a.ID).Scan(&patient); errors.Is(err, sql.ErrNoRows) {
			return core.E("not_found", 404)
		} else if err != nil {
			return err
		}
	case "appointment.cancel":
		if err := q.QueryRowContext(ctx, "SELECT patient_id FROM appointments WHERE id=?", resource).Scan(&patient); errors.Is(err, sql.ErrNoRows) {
			return core.E("not_found", 404)
		} else if err != nil {
			return err
		}
	case "child.request":
		return nil
	default:
		return core.E("forbidden", 403)
	}
	if patient != "" {
		return bound(ctx, q, a, patient)
	}
	return nil
}

func (s *Service) command(w http.ResponseWriter, r *http.Request, action, resource string, payload any, fn func(*sql.Tx) (any, error)) {
	ctx := r.Context()
	a := core.ActorFrom(ctx)
	if a.Portal == "staff" {
		switch action {
		case "visit.arrive":
			ctx = receptionCommandAuthority(ctx, a, "visits.create")
		case "visit.cancel", "visit.unarrive":
			ctx = receptionCommandAuthority(ctx, a, "visits.delete")
		case "visit.queue", "visit.carry_forward", "visit.restore":
			ctx = receptionCommandAuthority(ctx, a, "queue.manage|visits.manage")
		case "patient.merge":
			ctx = receptionCommandAuthority(ctx, a, "patients.merge", "patients.read")
		case "appointment.book":
			ctx = receptionCommandAuthority(ctx, a, "appointments.create")
		case "appointment.update", "appointment.swap", "appointment.reorder", "appointment.restore":
			ctx = receptionCommandAuthority(ctx, a, "appointments.manage")
		}
	}
	if a.Portal == "guardian" {
		if err := authorizeGuardianCommand(ctx, s.e.DB, a, action, resource); err != nil {
			core.Fail(w, r, err)
			return
		}
		ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error { return authorizeGuardianCommand(r.Context(), tx, a, action, resource) })
	}
	result, err := s.e.Command(ctx, a, core.Key(r), action, resource, payload, func(tx *sql.Tx) (any, error) {
		if err := s.requireRegistrationAction(ctx, tx, action); err != nil {
			return nil, err
		}
		return fn(tx)
	})
	handleOperationCommandResult(w, r, action, result, err)
}

// Apply the current HTTP actor's projection after Engine.Command has retrieved
// either a new result or an immutable cached response. Never rewrite that cache.
func handleOperationCommandResult(w http.ResponseWriter, r *http.Request, action string, result any, err error) {
	if err == nil {
		switch action {
		case "appointment.book", "appointment.update":
			result = projectAppointmentComplaint(result, core.ActorFrom(r.Context()))
		case "appointment.restore":
			actor := core.ActorFrom(r.Context())
			if row, ok := result.(map[string]any); ok {
				projected := make(map[string]any, len(row))
				for key, value := range row {
					if (key != "priceMinor" || receptionFinancialRead(actor)) && (key != "chiefComplaint" || receptionPreparationRead(actor)) {
						projected[key] = value
					}
				}
				result = projected
			}
		case "appointment.swap", "appointment.reorder":
			result = projectAppointmentSwap(result, core.ActorFrom(r.Context()))
		case "visit.arrive", "visit.queue", "visit.cancel", "visit.restore", "visit.room_entry", "visit.room_exit", "visit.registration", "visit.payment_choice", "visit.carry_forward":
			if row, ok := result.(map[string]any); ok {
				projected := make(map[string]any, len(row))
				for key, value := range row {
					projected[key] = value
				}
				projectVisits([]map[string]any{projected}, core.ActorFrom(r.Context()))
				result = projected
			}
		}
	}
	core.Handle(w, r, result, err)
}
