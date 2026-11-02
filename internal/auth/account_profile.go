package auth

import (
	"database/sql"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// A staff member can maintain their own contact details without account-
// administration grants. The account identity always comes from the session.
func (s *Service) staffAccountProfile(w http.ResponseWriter, r *http.Request) {
	a, csrf, err := s.authenticate(r, "staff")
	if err == nil && !s.csrf(r, csrf) {
		err = core.E("csrf_failed", 403)
	}
	if err == nil && a.Restricted {
		err = core.E("password_change_required", 403)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if r.Method == http.MethodGet {
		var username, name, phone, email string
		err = s.e.DB.QueryRowContext(r.Context(), "SELECT username,name,phone,email FROM users WHERE id=? AND portal='staff'", a.ID).Scan(&username, &name, &phone, &email)
		core.Handle(w, r, map[string]any{"id": a.ID, "username": username, "name": name, "phone": phone, "email": email}, err)
		return
	}
	var b struct {
		Name  string `json:"name"`
		Phone string `json:"phone"`
	}
	if err = core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	b.Name = strings.TrimSpace(b.Name)
	b.Phone = strings.TrimSpace(b.Phone)
	if b.Name == "" || !validPhone(b.Phone) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	cookie, _ := r.Cookie(cookieName("staff"))
	ctx := core.WithCommandAuthorization(r.Context(), s.commandAuthority(r.Context(), a, digest(cookie.Value), false))
	result, err := s.e.Command(ctx, a, core.Key(r), "account.profile.update", a.ID, b, func(tx *sql.Tx) (any, error) {
		access, err := core.ReadAccountApplicationAccess(ctx, tx, a.ID)
		if err != nil {
			return nil, err
		}
		if access.Managed {
			err = core.SaveAccountApplicationAccess(ctx, tx, a.ID, access.RoleID, access.Overrides, access.Version)
		} else {
			err = core.AdvanceAccountAccessVersion(ctx, tx, a.ID, access.Version)
		}
		if err != nil {
			return nil, err
		}
		_, err = tx.ExecContext(ctx, "UPDATE users SET name=?,phone=? WHERE id=? AND portal='staff'", b.Name, b.Phone, a.ID)
		return b, err
	})
	core.Handle(w, r, result, err)
}
