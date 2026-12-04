package auth

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

func (s *Service) issueGuardianLinkCode(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	actor := core.ActorFrom(ctx)
	cookie, err := r.Cookie(cookieName("guardian"))
	if err != nil || actor.Portal != "guardian" {
		core.Fail(w, r, core.E("unauthorized", http.StatusUnauthorized))
		return
	}
	sessionHash := digest(cookie.Value)
	code := identity.NewGuardianLinkCode()
	var expires time.Time
	err = s.e.WriteTransaction(ctx, func(tx *sql.Tx) error {
		if err := core.RequireGuardianPortal(ctx, tx); err != nil {
			return err
		}
		if err := s.commandAuthority(ctx, actor, sessionHash, true)(tx); err != nil {
			return err
		}
		expires = s.e.Now().Add(10 * time.Minute)
		_, err := tx.ExecContext(ctx, `INSERT INTO guardian_link_codes(guardian_id,session_hash,code_hash,expires_at) VALUES(?,?,?,?)
			ON CONFLICT(guardian_id) DO UPDATE SET session_hash=excluded.session_hash,code_hash=excluded.code_hash,expires_at=excluded.expires_at`,
			actor.ID, sessionHash, identity.GuardianLinkCodeDigest(code), expires.Unix())
		return err
	})
	core.Handle(w, r, map[string]string{"code": code, "expiresAt": core.Time(expires)}, err)
}
