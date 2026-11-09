package auth

import (
	"context"
	"database/sql"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

type accountProfileInput struct {
	Name   string  `json:"name,omitempty"`
	NameAr *string `json:"nameAr,omitempty"`
	NameEn *string `json:"nameEn,omitempty"`
	Phone  string  `json:"phone"`
	Email  *string `json:"email,omitempty"`
}

func (b *accountProfileInput) normalize() error {
	b.Name = strings.TrimSpace(b.Name)
	b.Phone = strings.TrimSpace(b.Phone)
	if b.NameAr != nil {
		name := strings.TrimSpace(*b.NameAr)
		if b.Name != "" && b.Name != name {
			return core.E("invalid_input", 400)
		}
		b.Name = name
		*b.NameAr = name
	}
	if b.NameEn != nil {
		*b.NameEn = strings.TrimSpace(*b.NameEn)
		if len(*b.NameEn) > 1000 {
			return core.E("invalid_input", 400)
		}
	}
	if b.Email != nil {
		*b.Email = strings.TrimSpace(*b.Email)
		if *b.Email != "" && !validEmail(*b.Email) {
			return core.E("invalid_input", 400)
		}
	}
	if b.Name == "" || !validPhone(b.Phone) {
		return core.E("invalid_input", 400)
	}
	return nil
}

type accountProfileReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func readAccountProfile(ctx context.Context, reader accountProfileReader, id string, guardian bool) (map[string]any, error) {
	var username, name, nameEn, phone, email, address, avatar string
	err := reader.QueryRowContext(ctx, "SELECT username,name,name_en,phone,email,address,COALESCE((SELECT avatar FROM account_photos WHERE user_id=users.id),'') FROM users WHERE id=?", id).Scan(&username, &name, &nameEn, &phone, &email, &address, &avatar)
	profile := map[string]any{"id": id, "username": username, "name": name, "nameAr": name, "nameEn": nameEn, "phone": phone, "email": email, "avatar": avatar}
	if guardian {
		profile["address"] = address
	}
	return profile, err
}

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
		profile, err := readAccountProfile(r.Context(), s.e.DB, a.ID, false)
		core.Handle(w, r, profile, err)
		return
	}
	var b accountProfileInput
	if err = core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err = b.normalize(); err != nil {
		core.Fail(w, r, err)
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
		_, err = tx.ExecContext(ctx, "UPDATE users SET name=?,name_en=COALESCE(?,name_en),phone=?,email=COALESCE(?,email) WHERE id=? AND portal='staff'", b.Name, b.NameEn, b.Phone, b.Email, a.ID)
		if err != nil {
			return nil, err
		}
		return readAccountProfile(ctx, tx, a.ID, false)
	})
	core.Handle(w, r, result, err)
}
