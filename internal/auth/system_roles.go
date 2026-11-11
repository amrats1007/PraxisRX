package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

func systemRoleAccounts(ctx context.Context, q core.AccessQueryer, roleID string) ([]roleAccount, error) {
	rows, err := q.QueryContext(ctx, "SELECT id,name,name_en,email,phone,username FROM users ORDER BY name,id")
	if err != nil {
		return nil, err
	}
	all := []roleAccount{}
	for rows.Next() {
		var a roleAccount
		if err = rows.Scan(&a.ID, &a.Name, &a.NameEn, &a.Email, &a.Phone, &a.Username); err != nil {
			break
		}
		all = append(all, a)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return nil, err
	}
	out := []roleAccount{}
	for _, account := range all {
		role, err := core.ResolveSystemRoleID(ctx, q, account.ID)
		if err != nil {
			return nil, err
		}
		if role == roleID {
			out = append(out, account)
		}
	}
	return out, nil
}

// Once shared authority exists, later legacy grant edits must not silently move
// an account into a different configured role.
func pinSystemRoleMemberships(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, "SELECT id FROM users WHERE portal='staff' AND NOT EXISTS(SELECT 1 FROM staff_workspace_roles w WHERE w.user_id=users.id)")
	if err != nil {
		return err
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return err
	}
	for _, id := range ids {
		role, err := core.ResolveSystemRoleID(ctx, tx, id)
		if err != nil {
			return err
		}
		if err = saveWorkspaceRole(tx, id, role); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) systemRoles(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	if err := core.RequireApplicationLevel(a, "roles", 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	out := []map[string]any{}
	ids, err := core.SystemRoleIDs(r.Context(), tx)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, id := range ids {
		role, e := core.ReadSystemRole(r.Context(), tx, id)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		assigned, e := systemRoleAccounts(r.Context(), tx, id)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		visible := []roleAccount{}
		for _, account := range assigned {
			portal := "staff"
			if id == "guardian" {
				portal = "guardian"
			}
			if core.RequireApplicationLevel(a, accountApplication(portal, role.BaseRole), 1) == nil {
				visible = append(visible, account)
			}
		}
		lock, e := core.ReadDataLock(r.Context(), tx, a, core.DataResource{ApplicationID: "roles", Type: "system-role", ID: id})
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		var value map[string]any
		_ = json.Unmarshal([]byte(core.JSON(role)), &value)
		value["assignedAccounts"] = visible
		value["inUse"] = len(assigned) > 0
		value["lock"] = lock
		out = append(out, value)
	}
	core.Reply(w, 200, out)
}

func (s *Service) saveSystemRole(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Version           int64                     `json:"version"`
		NameAr            *string                   `json:"nameAr,omitempty"`
		NameEn            *string                   `json:"nameEn,omitempty"`
		Levels            map[string]int            `json:"levels"`
		ApplicationScopes map[string]map[string]int `json:"applicationScopes"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	if core.IsFixedSystemRole(id) || id == "guardian" && (b.NameAr != nil || b.NameEn != nil) {
		core.Fail(w, r, core.E("protected_system_role", 403))
		return
	}
	if b.Version < 0 || b.Levels == nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if err := core.ValidateSystemRoleLevels(id, b.Levels); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.ApplicationScopes != nil {
		if id == "guardian" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		if err := core.ValidateApplicationScopes(b.ApplicationScopes); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	a := core.ActorFrom(r.Context())
	if err := core.RequireApplicationLevel(a, "roles", 3); err != nil {
		core.Fail(w, r, err)
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), "system_role.update", id, b, func(tx *sql.Tx) (any, error) {
		fresh, _, err := accountTarget(tx, a.ID)
		if err != nil {
			return nil, err
		}
		a = fresh
		role, err := core.ReadSystemRole(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		if role.Version != b.Version {
			return nil, core.E("conflict", 409)
		}
		if b.NameAr != nil {
			role.NameAr = *b.NameAr
		}
		if b.NameEn != nil {
			role.NameEn = *b.NameEn
		}
		if b.NameAr != nil || b.NameEn != nil {
			if err = validateRoleNames(r.Context(), tx, &role); err != nil {
				return nil, err
			}
		}
		scopes := role.ApplicationScopes
		if b.ApplicationScopes != nil {
			scopes = core.MergeApplicationScopes(scopes, b.ApplicationScopes)
		}
		if err = pinSystemRoleMemberships(r.Context(), tx); err != nil {
			return nil, err
		}
		if id != "guardian" {
			if err = canDelegate(a, delegationBaseLevels(b.Levels, b.ApplicationScopes != nil || role.ApplicationScopesConfigured)); err != nil {
				return nil, err
			}
			if b.ApplicationScopes != nil || role.ApplicationScopesConfigured {
				if err = canDelegateScopes(a, scopes); err != nil {
					return nil, err
				}
			}
		} else if err = core.RequireApplicationLevel(a, "guardians", 3); err != nil {
			return nil, err
		}
		assigned, err := systemRoleAccounts(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		for _, account := range assigned {
			target, _, err := accountTarget(tx, account.ID)
			if err != nil {
				return nil, err
			}
			if !accessDominates(a, target) {
				return nil, core.E("forbidden", 403)
			}
			app := accountApplication(target.Portal, target.WorkspaceRole)
			if err = core.RequireApplicationLevel(a, app, 3); err != nil {
				return nil, err
			}
			if err = s.e.GuardDataMutation(r.Context(), tx, core.DataResource{ApplicationID: app, Type: "user", ID: account.ID}); err != nil {
				return nil, err
			}
			// Pin inferred membership before shared access supersedes old matrices.
			if target.Portal == "staff" {
				if err = saveWorkspaceRole(tx, account.ID, role.BaseRole); err != nil {
					return nil, err
				}
			}
		}
		role.Levels = b.Levels
		role.ApplicationScopes = scopes
		role.ApplicationScopesConfigured = b.ApplicationScopes != nil || role.ApplicationScopesConfigured
		if _, err = core.PersistSystemRole(r.Context(), tx, role); err != nil {
			return nil, err
		}
		for _, account := range assigned {
			state, err := core.ReadAccountApplicationAccess(r.Context(), tx, account.ID)
			if err != nil {
				return nil, err
			}
			if state.Managed {
				_, err = tx.Exec("UPDATE account_application_access SET version=version+1 WHERE user_id=?", account.ID)
			} else {
				err = core.AdvanceAccountAccessVersion(r.Context(), tx, account.ID, state.Version)
			}
			if err != nil {
				return nil, err
			}
		}
		if id != "guardian" {
			if err = s.ensureAdministrator(r.Context(), tx); err != nil {
				return nil, err
			}
		}
		return core.ReadSystemRole(r.Context(), tx, id)
	})
	core.Handle(w, r, result, err)
}

func roleManagedAccountAccess(ctx context.Context, q core.AccessQueryer, id string) (core.AccountApplicationAccess, error) {
	state, err := core.ReadAccountApplicationAccess(ctx, q, id)
	if err != nil {
		return state, err
	}
	roleID, err := core.ResolveSystemRoleID(ctx, q, id)
	if err != nil {
		return state, err
	}
	role, err := core.ReadSystemRole(ctx, q, roleID)
	if err != nil {
		return state, err
	}
	if role.Configured {
		state.Managed = true
		state.RoleID = role.ID
		state.RoleName = role.NameAr
		state.Overrides = map[string]int{}
		state.Levels = role.Levels
		if role.ApplicationScopesConfigured {
			actor := core.Actor{ID: id, Portal: "staff"}
			if err := core.ApplyApplicationAccess(ctx, q, &actor); err != nil {
				return state, err
			}
			state.Levels = actor.ApplicationLevels
		}
	}
	return state, nil
}
