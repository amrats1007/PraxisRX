package auth

import (
	"context"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

const (
	guardianNameLimit               = 128
	guardianIdentityLimit           = 96
	guardianAddressLimit            = 256
	guardianPhoneLimit              = 32
	maxPendingGuardianRegistrations = 1000
)

func validGuardianFieldLength(value string, limit int) bool {
	return len(value) <= limit*utf8.UTFMax && utf8.RuneCountInString(value) <= limit
}

func guardianFieldError(field string) error {
	return core.WithDetails(core.E("invalid_input", http.StatusBadRequest), map[string]any{"fields": []string{field}})
}

func validGuardianIdentityClaim(value string) bool {
	return validGuardianFieldLength(value, guardianIdentityLimit) && identity.GuardianIdentityKey(value) != ""
}

func errGuardianUsernameUnavailable() error {
	return core.WithDetails(core.E("username_unavailable", 409), map[string]any{"fields": []string{"username"}})
}

func guardianUsernameTaken(ctx context.Context, q identity.Queryer, username string) (bool, error) {
	rows, err := q.QueryContext(ctx, "SELECT 1 FROM users WHERE portal='guardian' AND username=? LIMIT 1", strings.ToLower(strings.TrimSpace(username)))
	if err != nil {
		return false, err
	}
	defer rows.Close()
	return rows.Next(), rows.Err()
}

// The public form can validate the identity claim's size and format. Identity
// ownership is checked privately when staff verify and link the account.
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
	if b.Identity != "" && !validGuardianIdentityClaim(strings.TrimSpace(b.Identity)) {
		core.Fail(w, r, guardianFieldError("identity"))
		return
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
