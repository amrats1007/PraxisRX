package clinic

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
	case "chat.create":
	case "refund.request":
		if err := q.QueryRowContext(ctx, "SELECT patient_id FROM payments WHERE id=?", resource).Scan(&patient); errors.Is(err, sql.ErrNoRows) {
			return core.E("not_found", 404)
		} else if err != nil {
			return err
		}
	case "chat.message":
		_, err := threadAccess(ctx, q, a, resource)
		return err
	default:
		return core.E("forbidden", 403)
	}
	if patient != "" {
		return binding(ctx, q, a, patient)
	}
	return nil
}

func (s *Service) command(w http.ResponseWriter, r *http.Request, action, resource string, payload any, fn func(*sql.Tx) (any, error)) {
	ctx := r.Context()
	a := core.ActorFrom(ctx)
	if action == "chat.message" || action == "chat.save_clinical" {
		ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
			if a.Portal == "staff" {
				if _, err := chatStoredStaff(r.Context(), tx, a, action == "chat.save_clinical"); err != nil {
					return err
				}
			}
			patient, guardian, err := chatOriginal(r.Context(), tx, a, resource)
			if err != nil {
				return err
			}
			if action == "chat.message" {
				if err := chatSendDestination(r.Context(), tx, a, resource); err != nil {
					return err
				}
			}
			return chatReceiptAnchors(r.Context(), tx, a, core.Key(r), action, resource, patient, guardian)
		})
	}
	if a.Portal == "guardian" {
		if err := authorizeGuardianCommand(ctx, s.E.DB, a, action, resource); err != nil {
			core.Fail(w, r, err)
			return
		}
		ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error { return authorizeGuardianCommand(r.Context(), tx, a, action, resource) })
	}
	result, err := s.E.Command(ctx, a, core.Key(r), action, resource, payload, fn)
	if err == nil && a.Portal == "staff" {
		result, err = s.projectLegacyClinicalReceipt(ctx, action, resource, result)
	}
	core.Handle(w, r, result, err)
}
