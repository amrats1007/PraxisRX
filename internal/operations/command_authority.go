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
	case "appointment.book", "patient.guardian_demographics":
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
		case "visit.arrive", "visit.queue", "visit.cancel":
			ctx = receptionCommandAuthority(ctx, a, "queue.manage|visits.manage")
		case "appointment.update":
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
	result, err := s.e.Command(ctx, a, core.Key(r), action, resource, payload, fn)
	core.Handle(w, r, result, err)
}
