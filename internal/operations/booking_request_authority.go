package operations

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// Guardian-origin checks apply to the ORIGINAL child and account, including
// after a retained-source merge. Current authority is checked before replay.
func (s *Service) bookingGuardianAccountAuthority(ctx context.Context, tx *sql.Tx, guardian string) error {
	var portal string
	var active, restricted int
	err := tx.QueryRowContext(ctx, "SELECT portal,active,must_change FROM users WHERE id=?", guardian).Scan(&portal, &active, &restricted)
	if errors.Is(err, sql.ErrNoRows) || err == nil && (portal != "guardian" || active != 1) {
		return core.E("not_found", 404)
	}
	if err != nil {
		return err
	}
	if restricted != 0 {
		return core.E("forbidden", 403)
	}
	if s.guardianPolicyCheck == nil {
		return core.E("policy_acknowledgement_required", 403)
	}
	acknowledged, err := s.guardianPolicyCheck(ctx, tx, guardian)
	if err != nil {
		return err
	}
	if !acknowledged {
		return core.E("policy_acknowledgement_required", 403)
	}
	return nil
}

func (s *Service) bookingGuardianAuthority(ctx context.Context, tx *sql.Tx, guardian, patient string) error {
	if err := s.bookingGuardianAccountAuthority(ctx, tx, guardian); err != nil {
		return err
	}
	if err := bound(ctx, tx, core.Actor{ID: guardian, Portal: "guardian"}, patient); err != nil {
		return err
	}
	_, err := canonicalPatient(ctx, tx, patient)
	return err
}

func (s *Service) bookingRequestCommand(w http.ResponseWriter, r *http.Request, action, resource string, payload any, fn func(*sql.Tx) (any, error)) {
	ctx := r.Context()
	actor := core.ActorFrom(ctx)
	if actor.Portal == "staff" {
		required := "appointments.review"
		if action == "booking_request.cancel" {
			required = "appointments.delete"
		}
		if !actor.Can(required) || action == "booking_request.approve" && !actor.Can("appointments.create") {
			core.Fail(w, r, core.E("forbidden", 403))
			return
		}
		if action == "booking_request.approve" {
			ctx = receptionCommandAuthority(ctx, actor, "appointments.review", "appointments.create")
		} else {
			ctx = receptionCommandAuthority(ctx, actor, required)
		}
	}
	ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		if action == "booking_request.create" {
			if actor.Portal != "guardian" {
				return core.E("forbidden", 403)
			}
			return s.bookingGuardianAuthority(r.Context(), tx, actor.ID, resource)
		}
		request, err := s.bookingRequest(r.Context(), tx, resource, s.e.Now())
		if err != nil {
			return err
		}
		if actor.Portal == "guardian" {
			if action != "booking_request.cancel" || request.GuardianID != actor.ID {
				return core.E("not_found", 404)
			}
			return s.bookingGuardianAuthority(r.Context(), tx, request.GuardianID, request.PatientID)
		}
		if actor.Portal != "staff" {
			return core.E("forbidden", 403)
		}
		if action != "booking_request.approve" {
			return nil
		}
		if err = s.bookingGuardianAuthority(r.Context(), tx, request.GuardianID, request.PatientID); err != nil {
			return err
		}
		if request.AppointmentID != "" {
			var patient, owner, source string
			err = tx.QueryRowContext(r.Context(), "SELECT patient_id,actor_id,source FROM appointments WHERE id=?", request.AppointmentID).Scan(&patient, &owner, &source)
			if errors.Is(err, sql.ErrNoRows) || err == nil && (patient != request.PatientID || owner != request.GuardianID || source != "guardian") {
				return core.E("booking_request_integrity", 409)
			}
			if err != nil {
				return err
			}
		}
		// The successful command increments its own version. Version/pending
		// comparisons belong only to the fresh callback, never before cache.
		return nil
	})
	s.command(w, r.WithContext(ctx), action, resource, payload, fn)
}
