package auth

import (
	"context"
	"database/sql"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

func validateRoleNames(ctx context.Context, q core.AccessQueryer, role *core.SystemRole) error {
	role.NameAr = strings.TrimSpace(role.NameAr)
	role.NameEn = strings.TrimSpace(role.NameEn)
	if role.NameAr == "" || len(role.NameAr) > 250 || len(role.NameEn) > 250 {
		return core.E("invalid_input", 400)
	}
	if role.NameEn == "" {
		role.NameEn = role.NameAr
	}
	ids, err := core.SystemRoleIDs(ctx, q)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if id == role.ID {
			continue
		}
		other, err := core.ReadSystemRole(ctx, q, id)
		if err != nil {
			return err
		}
		if strings.EqualFold(role.NameAr, other.NameAr) || strings.EqualFold(role.NameEn, other.NameEn) {
			return core.E("role_name_exists", 409)
		}
	}
	return nil
}

// Account managers can choose roles they may delegate without gaining access
// to role administration, permission matrices or linked-account metadata.
func (s *Service) systemRoleOptions(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	a, _, err = accountTarget(tx, a.ID)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if core.RequireApplicationLevel(a, "team", 2) != nil && core.RequireApplicationLevel(a, "administrators", 2) != nil {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	ids, err := core.SystemRoleIDs(r.Context(), tx)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []map[string]string{}
	for _, id := range ids {
		if id == "guardian" {
			continue
		}
		role, err := core.ReadSystemRole(r.Context(), tx, id)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if core.RequireApplicationLevel(a, accountApplication("staff", role.BaseRole), 2) != nil || canDelegateSystemRole(a, role) != nil {
			continue
		}
		out = append(out, map[string]string{"id": role.ID, "nameAr": role.NameAr, "nameEn": role.NameEn, "baseRole": role.BaseRole})
	}
	core.Reply(w, 200, out)
}

func (s *Service) createSystemRole(w http.ResponseWriter, r *http.Request) {
	var b struct {
		NameAr            string                    `json:"nameAr"`
		NameEn            string                    `json:"nameEn"`
		BaseRole          string                    `json:"baseRole"`
		Levels            map[string]int            `json:"levels"`
		ApplicationScopes map[string]map[string]int `json:"applicationScopes,omitempty"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.BaseRole != "doctor" && b.BaseRole != "assistant" && b.BaseRole != "clinician" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if b.Levels == nil {
		b.Levels = map[string]int{}
	}
	if err := core.ValidateSystemRoleLevels(b.BaseRole, b.Levels); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.ApplicationScopes != nil {
		if err := core.ValidateApplicationScopes(b.ApplicationScopes); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	a := core.ActorFrom(r.Context())
	if err := core.RequireApplicationLevel(a, "roles", 2); err != nil {
		core.Fail(w, r, err)
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), "system_role.create", "", b, func(tx *sql.Tx) (any, error) {
		fresh, _, err := accountTarget(tx, a.ID)
		if err != nil {
			return nil, err
		}
		a = fresh
		role, _ := core.SystemRoleByID(b.BaseRole)
		role.ID, role.BaseRole, role.NameAr, role.NameEn = core.ID(), b.BaseRole, b.NameAr, b.NameEn
		role.Levels = b.Levels
		role.ApplicationScopes = core.MergeApplicationScopes(core.SeedApplicationScopes(b.Levels), b.ApplicationScopes)
		role.ApplicationScopesConfigured = b.ApplicationScopes != nil
		if err := validateRoleNames(r.Context(), tx, &role); err != nil {
			return nil, err
		}
		if err := canDelegate(a, delegationBaseLevels(role.Levels, role.ApplicationScopesConfigured)); err != nil {
			return nil, err
		}
		if role.ApplicationScopesConfigured {
			if err := canDelegateScopes(a, role.ApplicationScopes); err != nil {
				return nil, err
			}
		}
		return core.PersistSystemRole(r.Context(), tx, role)
	})
	core.Handle(w, r, result, err)
}

func (s *Service) deleteSystemRole(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	if id == "admin" || id == "guardian" {
		core.Fail(w, r, core.E("protected_system_role", 403))
		return
	}
	a := core.ActorFrom(r.Context())
	if err := core.RequireApplicationLevel(a, "roles", 5); err != nil {
		core.Fail(w, r, err)
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), "system_role.delete", id, b, func(tx *sql.Tx) (any, error) {
		role, err := core.ReadSystemRole(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		if b.Version != role.Version {
			return nil, core.E("conflict", 409)
		}
		accounts, err := systemRoleAccounts(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		if len(accounts) > 0 {
			return nil, core.E("role_in_use", 409)
		}
		if err := pinSystemRoleMemberships(r.Context(), tx); err != nil {
			return nil, err
		}
		_, err = tx.ExecContext(r.Context(), `INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version,deleted) VALUES(?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET deleted=1,version=excluded.version`, id, role.BaseRole, role.NameAr, role.NameEn, role.Version+1)
		return map[string]bool{"deleted": true}, err
	})
	core.Handle(w, r, result, err)
}

// The role identity owns grants, while workspace_role keeps its original
// routing meaning. Explicit membership is needed only for custom roles.
func saveSystemRoleMembership(ctx context.Context, tx *sql.Tx, userID, roleID, workspace string) error {
	role, err := core.ReadSystemRole(ctx, tx, roleID)
	if err != nil {
		return err
	}
	if role.BaseRole != workspace || workspace == "guardian" {
		return core.E("invalid_input", 400)
	}
	if _, builtin := core.SystemRoleByID(roleID); builtin {
		_, err = tx.ExecContext(ctx, "DELETE FROM system_role_memberships WHERE user_id=?", userID)
	} else {
		_, err = tx.ExecContext(ctx, "INSERT INTO system_role_memberships(user_id,role_id) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET role_id=excluded.role_id", userID, roleID)
	}
	return err
}
