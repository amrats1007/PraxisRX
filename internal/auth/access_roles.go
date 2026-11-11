package auth

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
)

type accessRoleInput struct {
	Version     int64          `json:"version"`
	NameAr      string         `json:"nameAr"`
	NameEn      string         `json:"nameEn"`
	Description string         `json:"description"`
	Levels      map[string]int `json:"levels"`
}
type roleAccount struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	NameEn   string `json:"nameEn"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
	Username string `json:"username"`
}

func roleAccounts(ctx context.Context, q core.AccessQueryer, id string) ([]roleAccount, error) {
	rows, err := q.QueryContext(ctx, "SELECT u.id,u.name,u.name_en,u.email,u.phone,u.username FROM account_application_access a JOIN users u ON u.id=a.user_id WHERE a.role_id=? ORDER BY u.name", id)
	if err != nil {
		return nil, err
	}
	out := []roleAccount{}
	for rows.Next() {
		var a roleAccount
		if err = rows.Scan(&a.ID, &a.Name, &a.NameEn, &a.Email, &a.Phone, &a.Username); err != nil {
			break
		}
		out = append(out, a)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	return out, err
}
func roleLevels(ctx context.Context, q core.AccessQueryer, id string) (map[string]int, error) {
	rows, err := q.QueryContext(ctx, "SELECT application_id,level FROM access_role_grants WHERE role_id=?", id)
	if err != nil {
		return nil, err
	}
	out := map[string]int{}
	for rows.Next() {
		var app string
		var level int
		if err = rows.Scan(&app, &level); err != nil {
			break
		}
		// Keep legacy grants stored, but omit retired applications from editors.
		if core.IsCurrentApplication(app) {
			out[app] = level
		}
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	return out, err
}
func (s *Service) accessRoles(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	if err := core.RequireApplicationLevel(a, "roles", 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	rows, err := s.e.DB.QueryContext(r.Context(), "SELECT id,name_ar,name_en,description,version FROM access_roles ORDER BY name_ar")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []map[string]any{}
	for rows.Next() {
		var id, ar, en, description string
		var version int64
		if err = rows.Scan(&id, &ar, &en, &description, &version); err != nil {
			break
		}
		out = append(out, map[string]any{"id": id, "nameAr": ar, "nameEn": en, "description": description, "version": version})
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, role := range out {
		id := role["id"].(string)
		levels, e := roleLevels(r.Context(), s.e.DB, id)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		accounts, e := roleAccounts(r.Context(), s.e.DB, id)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		visible := []roleAccount{}
		for _, account := range accounts {
			var portal, workspace string
			e = s.e.DB.QueryRowContext(r.Context(), "SELECT portal,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?", account.ID).Scan(&portal, &workspace)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			workspace, e = core.ResolveSystemRoleID(r.Context(), s.e.DB, account.ID)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			if core.RequireApplicationLevel(a, accountApplication(portal, workspace), 1) == nil {
				visible = append(visible, account)
			}
		}
		lock, e := core.ReadDataLock(r.Context(), s.e.DB, a, core.DataResource{ApplicationID: "roles", Type: "role", ID: id})
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		role["levels"] = levels
		role["assignedAccounts"] = visible
		role["lock"] = lock
	}
	core.Reply(w, 200, out)
}
func (s *Service) saveAccessRole(w http.ResponseWriter, r *http.Request) {
	var b accessRoleInput
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	b.NameAr = strings.TrimSpace(b.NameAr)
	if b.NameAr == "" || len(b.NameAr) > 250 || len(b.NameEn) > 250 || len(b.Description) > 2000 || b.Version < 0 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if err := validateLevels(b.Levels); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	create := r.Method == "POST"
	action := "access_role.update"
	minimum := 3
	if create {
		action = "access_role.create"
		minimum = 2
	}
	if err := core.RequireApplicationLevel(a, "roles", minimum); err != nil {
		core.Fail(w, r, err)
		return
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), action, id, b, func(tx *sql.Tx) (any, error) {
		fresh, _, err := accountTarget(tx, a.ID)
		if err != nil {
			return nil, err
		}
		a = fresh
		if err := canDelegate(a, b.Levels); err != nil {
			return nil, err
		}
		roleID := id
		var version int64
		assigned := []roleAccount{}
		if create {
			if b.Version != 0 {
				return nil, core.E("conflict", 409)
			}
			roleID = core.ID()
		} else {
			if err := tx.QueryRow("SELECT version FROM access_roles WHERE id=?", id).Scan(&version); err != nil {
				return nil, err
			}
			if version != b.Version {
				return nil, core.E("conflict", 409)
			}
			var err error
			assigned, err = roleAccounts(r.Context(), tx, id)
			if err != nil {
				return nil, err
			}
		}
		before := map[string]core.AccountApplicationAccess{}
		affectedAdministrator := false
		for _, account := range assigned {
			access, err := core.ReadAccountApplicationAccess(r.Context(), tx, account.ID)
			if err != nil {
				return nil, err
			}
			before[account.ID] = access
			target, active, err := accountTarget(tx, account.ID)
			if err != nil {
				return nil, err
			}
			if active && isAccessAdministrator(target) {
				affectedAdministrator = true
			}
		}
		if create {
			if _, err := tx.Exec("INSERT INTO access_roles(id,name_ar,name_en,description,version) VALUES(?,?,?,?,1)", roleID, b.NameAr, b.NameEn, b.Description); err != nil {
				return nil, err
			}
		} else {
			if _, err := tx.Exec("UPDATE access_roles SET name_ar=?,name_en=?,description=?,version=version+1 WHERE id=?", b.NameAr, b.NameEn, b.Description, id); err != nil {
				return nil, err
			}
			if _, err := tx.Exec("DELETE FROM access_role_grants WHERE role_id=?", id); err != nil {
				return nil, err
			}
		}
		for app, level := range b.Levels {
			if _, err := tx.Exec("INSERT INTO access_role_grants(role_id,application_id,level) VALUES(?,?,?)", roleID, app, level); err != nil {
				return nil, err
			}
		}
		for _, account := range assigned {
			next, err := core.ReadAccountApplicationAccess(r.Context(), tx, account.ID)
			if err != nil {
				return nil, err
			}
			old := before[account.ID]
			if sameLevels(old.Levels, next.Levels) {
				continue
			}
			if account.ID == a.ID {
				for app, level := range next.Levels {
					if level > old.Levels[app] {
						return nil, core.E("own_access_increase_forbidden", 403)
					}
				}
			}
			target, _, err := accountTarget(tx, account.ID)
			if err != nil {
				return nil, err
			}
			if err = core.RequireApplicationLevel(a, accountApplication(target.Portal, target.WorkspaceRole), 3); err != nil {
				return nil, err
			}
			if !accessDominates(a, core.Actor{ApplicationLevels: old.Levels}) {
				return nil, core.E("forbidden", 403)
			}
			lock, err := core.ReadDataLock(r.Context(), tx, a, core.DataResource{ApplicationID: accountApplication(target.Portal, target.WorkspaceRole), Type: "user", ID: account.ID})
			if err != nil {
				return nil, err
			}
			if lock.Closed {
				return nil, core.WithDetails(core.E("data_closed", 423), map[string]any{"lockedAccounts": []roleAccount{account}})
			}
			if _, err = tx.Exec("UPDATE account_application_access SET version=version+1 WHERE user_id=?", account.ID); err != nil {
				return nil, err
			}
			if _, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", account.ID); err != nil {
				return nil, err
			}
		}
		if affectedAdministrator {
			if err := s.ensureAdministrator(r.Context(), tx); err != nil {
				return nil, err
			}
		}
		return map[string]any{"id": roleID, "version": version + 1, "nameAr": b.NameAr, "nameEn": b.NameEn, "description": b.Description, "levels": b.Levels}, nil
	})
	core.Handle(w, r, result, err)
}
func sameLevels(a, b map[string]int) bool {
	for id, level := range a {
		if level != b[id] {
			return false
		}
	}
	for id, level := range b {
		if level != a[id] {
			return false
		}
	}
	return true
}
func (s *Service) deleteAccessRole(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	if err := core.RequireApplicationLevel(a, "roles", 5); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	result, err := s.e.Command(r.Context(), a, core.Key(r), "access_role.delete", id, b, func(tx *sql.Tx) (any, error) {
		var version int64
		if err := tx.QueryRow("SELECT version FROM access_roles WHERE id=?", id).Scan(&version); err != nil {
			return nil, err
		}
		if b.Version != version {
			return nil, core.E("conflict", 409)
		}
		accounts, err := roleAccounts(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		if len(accounts) > 0 {
			return nil, core.E("role_in_use", 409)
		}
		if _, err = tx.Exec("DELETE FROM access_role_grants WHERE role_id=?", id); err != nil {
			return nil, err
		}
		_, err = tx.Exec("DELETE FROM access_roles WHERE id=?", id)
		return map[string]bool{"deleted": true}, err
	})
	core.Handle(w, r, result, err)
}
