package auth

import (
	"context"
	"database/sql"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// GuardianPoliciesAcknowledged reports consent to the current published version
// of each required policy in a language the guardian actually acknowledged.
func (s *Service) GuardianPoliciesAcknowledged(ctx context.Context, id string) (bool, error) {
	return guardianPoliciesAcknowledged(ctx, s.e.DB, id)
}

// GuardianPoliciesAcknowledgedTx uses exactly the current published-policy
// rules inside the caller's transaction, including staff-origin approvals.
func (s *Service) GuardianPoliciesAcknowledgedTx(ctx context.Context, tx *sql.Tx, id string) (bool, error) {
	return guardianPoliciesAcknowledged(ctx, tx, id)
}

type policyQueryer interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func guardianPoliciesAcknowledged(ctx context.Context, q policyQueryer, id string) (bool, error) {
	var count int
	err := q.QueryRowContext(ctx, `SELECT COUNT(DISTINCT p.kind) FROM acknowledgements a JOIN policies p ON p.id=a.policy_id WHERE a.user_id=? AND p.kind IN ('terms','privacy','refund') AND p.published=1 AND p.version=(SELECT MAX(current.version) FROM policies current WHERE current.kind=p.kind AND current.language=p.language AND current.published=1)`, id).Scan(&count)
	return count == 3, err
}

func guardianPolicyExempt(r *http.Request) bool {
	switch r.URL.Path {
	case "/api/v1/guardian/profile":
		return r.Method == "GET" || r.Method == "PUT"
	case "/api/v1/guardian/profile/avatar":
		return r.Method == "PUT"
	case "/api/v1/guardian/profile/preferences":
		return r.Method == "PUT"
	case "/api/v1/guardian/children":
		return r.Method == "GET" || r.Method == "POST"
	case "/api/v1/guardian/policies":
		return r.Method == "GET"
	case "/api/v1/guardian/policies/acknowledge":
		return r.Method == "POST"
	}
	return false
}

func validateCurrentPolicySelection(ctx context.Context, tx *sql.Tx, ids []string) error {
	seenIDs := map[string]bool{}
	seenKinds := map[string]bool{}
	if len(ids) > 6 {
		return core.E("policy_acknowledgement_required", 400)
	}
	for _, id := range ids {
		if seenIDs[id] {
			return core.E("policy_acknowledgement_required", 400)
		}
		seenIDs[id] = true
		var kind string
		err := tx.QueryRowContext(ctx, `SELECT p.kind FROM policies p WHERE p.id=? AND p.published=1 AND p.kind IN ('terms','privacy','refund') AND p.version=(SELECT MAX(current.version) FROM policies current WHERE current.kind=p.kind AND current.language=p.language AND current.published=1)`, id).Scan(&kind)
		if errors.Is(err, sql.ErrNoRows) {
			return core.E("policy_acknowledgement_required", 400)
		}
		if err != nil {
			return err
		}
		seenKinds[kind] = true
	}
	for _, kind := range []string{"terms", "privacy", "refund"} {
		if !seenKinds[kind] {
			return core.E("policy_acknowledgement_required", 400)
		}
	}
	return nil
}

func (s *Service) guardianPolicies(w http.ResponseWriter, r *http.Request) {
	acknowledged, err := s.GuardianPoliciesAcknowledged(r.Context(), core.ActorFrom(r.Context()).ID)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]any{"acknowledged": acknowledged, "policies": s.policyList(r.Context(), true)})
}

func (s *Service) acknowledgePolicies(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PolicyIDs []string `json:"policyIds"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	_, err := s.e.Command(r.Context(), a, core.Key(r), "policies.acknowledge", a.ID, in, func(tx *sql.Tx) (any, error) {
		if err := validateCurrentPolicySelection(r.Context(), tx, in.PolicyIDs); err != nil {
			return nil, err
		}
		for _, id := range in.PolicyIDs {
			if _, err := tx.ExecContext(r.Context(), "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES(?,?,?) ON CONFLICT(user_id,policy_id) DO NOTHING", a.ID, id, core.Time(s.e.Now())); err != nil {
				return nil, err
			}
		}
		return map[string]bool{"acknowledged": true}, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	// A cached acceptance never claims consent to a later publication.
	acknowledged, err := s.GuardianPoliciesAcknowledged(r.Context(), a.ID)
	if err == nil && !acknowledged {
		err = core.E("policy_acknowledgement_required", 409)
	}
	core.Handle(w, r, map[string]bool{"acknowledged": acknowledged}, err)
}

func (s *Service) replySession(w http.ResponseWriter, r *http.Request, a core.Actor, csrf string, err error) {
	out := map[string]any{"actor": a, "csrf": csrf}
	if err == nil && a.Portal == "staff" {
		var access core.AccountApplicationAccess
		access, err = roleManagedAccountAccess(r.Context(), s.e.DB, a.ID)
		out["applicationAccess"] = access
	}
	if err == nil && a.Portal == "guardian" {
		var acknowledged bool
		acknowledged, err = s.GuardianPoliciesAcknowledged(r.Context(), a.ID)
		out["policiesAcknowledged"] = acknowledged
	}
	core.Handle(w, r, out, err)
}
