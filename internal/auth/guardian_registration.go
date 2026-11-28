package auth

import (
	"context"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

// errGuardianAccountExists answers a public sign-up whose ID number already
// has a guardian account. Unlike the staff duplicate check it carries no
// details: the person signing up is not authenticated, so the existing account
// is never described, only that they should sign in or ask the clinic.
func errGuardianAccountExists() error {
	return core.WithDetails(core.E("guardian_account_exists", 409), map[string]any{"fields": []string{"identity"}})
}

func errGuardianUsernameUnavailable() error {
	return core.WithDetails(core.E("username_unavailable", 409), map[string]any{"fields": []string{"username"}})
}

// guardianIdentityTaken keeps one portal account per guardian for public
// sign-up as staff creation does (rejectDuplicateGuardian): the same ID number
// is never a second person. A shared phone is allowed, since family members
// signing up themselves often share one number.
func guardianIdentityTaken(ctx context.Context, q identity.Queryer, value string) (bool, error) {
	if identity.GuardianIdentityKey(value) == "" {
		return false, nil
	}
	matches, err := identity.GuardianMatches(ctx, q, "", value)
	if err != nil {
		return false, err
	}
	for _, m := range matches {
		if m.Field == "identity" {
			return true, nil
		}
	}
	return false, nil
}

func guardianUsernameTaken(ctx context.Context, q identity.Queryer, username string) (bool, error) {
	rows, err := q.QueryContext(ctx, "SELECT 1 FROM users WHERE portal='guardian' AND username=? LIMIT 1", strings.ToLower(strings.TrimSpace(username)))
	if err != nil {
		return false, err
	}
	defer rows.Close()
	return rows.Next(), rows.Err()
}

// checkGuardianRegistration lets the sign-up form confirm a step before the
// guardian moves on, so a taken username or an ID number that already has an
// account is reported on the step where it was typed rather than after the
// policies are accepted. It changes nothing; registration checks again.
func (s *Service) checkGuardianRegistration(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		core.Fail(w, r, core.E("rate_limited", 429))
		return
	}
	var b struct {
		Username string `json:"username"`
		Identity string `json:"identity"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if strings.TrimSpace(b.Identity) != "" {
		taken, err := guardianIdentityTaken(r.Context(), s.e.DB, b.Identity)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if taken {
			core.Fail(w, r, errGuardianAccountExists())
			return
		}
	}
	if b.Username != "" {
		if !validUsername(b.Username) {
			core.Fail(w, r, core.WithDetails(core.E("invalid_username", 400), map[string]any{"fields": []string{"username"}}))
			return
		}
		taken, err := guardianUsernameTaken(r.Context(), s.e.DB, b.Username)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if taken {
			core.Fail(w, r, errGuardianUsernameUnavailable())
			return
		}
	}
	core.Reply(w, 200, map[string]any{"available": true})
}
