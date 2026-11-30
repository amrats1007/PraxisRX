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

// Staff approving a request see why the guardian's authority is gone instead
// of a bare not_found: an inactive account or a removed link.
func (s *Service) approvalGuardianAuthority(ctx context.Context, tx *sql.Tx, guardian, patient string) error {
	var active int
	err := tx.QueryRowContext(ctx, "SELECT active FROM users WHERE id=? AND portal='guardian'", guardian).Scan(&active)
	if errors.Is(err, sql.ErrNoRows) || err == nil && active != 1 {
		return core.E("booking_request_guardian_inactive", 409)
	}
	if err != nil {
		return err
	}
	if err = bound(ctx, tx, core.Actor{ID: guardian, Portal: "guardian"}, patient); err != nil {
		var coded *core.Error
		if errors.As(err, &coded) && coded.Code == "not_found" {
			return core.E("booking_request_guardian_unlinked", 409)
		}
		return err
	}
	return s.bookingGuardianAuthority(ctx, tx, guardian, patient)
}

// closeUnlinkedBookingRequests withdraws a guardian's pending requests for a
// child once their link is removed: they can no longer be booked, so they
// must not wait in the reception list.
func (s *Service) closeUnlinkedBookingRequests(ctx context.Context, tx *sql.Tx, guardian, patient, reason string) error {
	ids, err := rows(ctx, tx, "SELECT id FROM booking_requests WHERE guardian_id=? AND patient_id=? AND status='pending'", guardian, patient)
	if err != nil {
		return err
	}
	actor := core.ActorFrom(ctx).ID
	for _, row := range ids {
		id := row["id"].(string)
		if _, err = tx.ExecContext(ctx, "UPDATE booking_requests SET status='cancelled',reason=?,version=version+1,updated_at=? WHERE id=? AND status='pending'", reason, s.now(), id); err != nil {
			return err
		}
		if err = s.bookingRequestHistory(ctx, tx, id, actor); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) bookingRequestCommand(w http.ResponseWriter, r *http.Request, action, resource string, payload any, fn func(*sql.Tx) (any, error)) {
	ctx := r.Context()
	actor := core.ActorFrom(ctx)
	if actor.Portal == "staff" {
		// Staff complete a guardian request by booking it; they no longer
		// reject or cancel requests, so approval is the only staff decision.
		if action != "booking_request.approve" || !actor.Can("appointments.review") || !actor.Can("appointments.create") {
			core.Fail(w, r, core.E("forbidden", 403))
			return
		}
		ctx = receptionCommandAuthority(ctx, actor, "appointments.review", "appointments.create")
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
			if (action != "booking_request.cancel" && action != "booking_request.update") || request.GuardianID != actor.ID {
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
		if err = s.approvalGuardianAuthority(r.Context(), tx, request.GuardianID, request.PatientID); err != nil {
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
