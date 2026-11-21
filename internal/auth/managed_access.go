package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

type applicationAccessInput struct {
	Version   int64          `json:"version"`
	RoleID    string         `json:"roleId"`
	Overrides map[string]int `json:"overrides"`
}

func accountApplication(portal, role string) string {
	if portal == "guardian" {
		return "guardians"
	}
	if role == "admin" {
		return "administrators"
	}
	return "team"
}
func (s *Service) registerManagedAccess(m *http.ServeMux) {
	m.Handle("GET /api/v1/staff/system-role-options", s.Middleware("", s.systemRoleOptions))
	m.Handle("GET /api/v1/staff/system-roles", s.Middleware("users.manage", s.systemRoles))
	m.Handle("PUT /api/v1/staff/system-roles/{id}", s.Middleware("users.manage", s.saveSystemRole))
	m.Handle("POST /api/v1/staff/system-roles", s.Middleware("users.create", s.createSystemRole))
	m.Handle("DELETE /api/v1/staff/system-roles/{id}", s.Middleware("users.delete", s.deleteSystemRole))
	m.Handle("GET /api/v1/staff/access-applications", s.Middleware("users.manage", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, core.ApplicationCatalog()) }))
	m.Handle("GET /api/v1/staff/users/{id}/application-access", s.Middleware("users.manage", s.accountApplicationAccess))
	m.Handle("GET /api/v1/staff/access-roles", s.Middleware("users.manage", s.accessRoles))
	m.Handle("POST /api/v1/staff/access-roles", s.Middleware("users.manage", s.saveAccessRole))
	m.Handle("PUT /api/v1/staff/access-roles/{id}", s.Middleware("users.manage", s.saveAccessRole))
	m.Handle("DELETE /api/v1/staff/access-roles/{id}", s.Middleware("users.manage", s.deleteAccessRole))
}
func validateLevels(levels map[string]int) error {
	known := map[string]bool{}
	readOnly := map[string]bool{}
	for _, app := range core.ApplicationCatalog() {
		known[app.ID] = true
		readOnly[app.ID] = app.ReadOnly
	}
	for id, level := range levels {
		if !known[id] || level < 0 || level > 5 || readOnly[id] && level > 1 {
			return core.E("invalid_input", 400)
		}
	}
	return nil
}
func canDelegate(a core.Actor, levels map[string]int) error {
	for id, level := range levels {
		if level > 0 {
			first := level
			if a.ApplicationLevels == nil {
				first = 1
			}
			for capability := first; capability <= level; capability++ {
				if err := core.RequireApplicationLevel(a, id, capability); err != nil {
					return core.WithDetails(core.E("delegation_forbidden", 403), map[string]any{"applicationId": id, "requestedLevel": level, "missingLevel": capability})
				}
			}
		}
	}
	return nil
}
func (s *Service) checkProposedAccess(ctx context.Context, q core.AccessQueryer, a core.Actor, b applicationAccessInput) (map[string]int, error) {
	if b.Version < 0 {
		return nil, core.E("invalid_input", 400)
	}
	if err := validateLevels(b.Overrides); err != nil {
		return nil, err
	}
	levels := map[string]int{}
	if b.RoleID != "" {
		var exists int
		if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM access_roles WHERE id=?", b.RoleID).Scan(&exists); err != nil {
			return nil, err
		}
		if exists != 1 {
			return nil, core.E("not_found", 404)
		}
		rows, err := q.QueryContext(ctx, "SELECT application_id,level FROM access_role_grants WHERE role_id=?", b.RoleID)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var id string
			var level int
			if err = rows.Scan(&id, &level); err != nil {
				rows.Close()
				return nil, err
			}
			if core.IsCurrentApplication(id) {
				levels[id] = level
			}
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, err
		}
	}
	for id, level := range b.Overrides {
		levels[id] = level
	}
	if err := canDelegate(a, levels); err != nil {
		return nil, err
	}
	return levels, nil
}
func accessDominates(a, target core.Actor) bool {
	if target.Portal == "guardian" {
		return true
	}
	if target.ApplicationScopes != nil && canDelegateScopes(a, target.ApplicationScopes) != nil {
		return false
	}
	if target.ApplicationLevels == nil {
		if !dominates(a, target) {
			return false
		}
		// A broad old grant describes every sibling it historically admitted.
		// A managed editor cannot gain authority over that account merely because
		// one selected application projects the same route permission.
		if a.ApplicationLevels != nil {
			for _, app := range core.ApplicationCatalog() {
				for level := 1; level <= 5; level++ {
					if core.RequireApplicationLevel(target, app.ID, level) == nil && core.RequireApplicationLevel(a, app.ID, level) != nil {
						return false
					}
				}
			}
		}
		return true
	}
	return canDelegate(a, delegationBaseLevels(target.ApplicationLevels, target.ApplicationScopesConfigured)) == nil
}
func (s *Service) accountApplicationAccess(w http.ResponseWriter, r *http.Request) {
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	var portal, role string
	err = tx.QueryRowContext(r.Context(), "SELECT portal,COALESCE((SELECT workspace_role FROM staff_workspace_roles WHERE user_id=users.id),'') FROM users WHERE id=?", r.PathValue("id")).Scan(&portal, &role)
	if errors.Is(err, sql.ErrNoRows) {
		err = core.E("not_found", 404)
	}
	if err == nil && core.ActorFrom(r.Context()).ApplicationLevels != nil {
		if portal == "staff" {
			role, err = core.ResolveSystemRoleID(r.Context(), tx, r.PathValue("id"))
		}
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		err = core.RequireApplicationLevel(core.ActorFrom(r.Context()), accountApplication(portal, role), 1)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	access, err := roleManagedAccountAccess(r.Context(), tx, r.PathValue("id"))
	if err == nil {
		err = tx.Commit()
	}
	core.Handle(w, r, access, err)
}
func (s *Service) managedUsers(w http.ResponseWriter, r *http.Request) {
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(r.Context(), "SELECT u.id,u.portal,u.username,u.name,u.name_en,u.phone,u.email,u.address,u.identity,u.permissions,u.active,u.must_change,COALESCE(w.workspace_role,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id ORDER BY u.name")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	result := []map[string]any{}
	a := core.ActorFrom(r.Context())
	for rows.Next() {
		var id, portal, username, name, nameEn, phone, email, address, identity, raw, role string
		var active, must int
		if err = rows.Scan(&id, &portal, &username, &name, &nameEn, &phone, &email, &address, &identity, &raw, &active, &must, &role); err != nil {
			break
		}
		var p []string
		json.Unmarshal([]byte(raw), &p)
		result = append(result, map[string]any{"id": id, "portal": portal, "username": username, "name": name, "nameEn": nameEn, "phone": phone, "email": email, "address": address, "identity": identity, "permissions": p, "active": active == 1, "mustChangePassword": must == 1, "workspaceRole": role})
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, row := range result {
		role, e := core.ResolveSystemRoleID(r.Context(), tx, row["id"].(string))
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		if row["portal"] == "staff" {
			definition, err := core.ReadSystemRole(r.Context(), tx, role)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			row["workspaceRole"] = definition.BaseRole
			row["systemRoleId"] = role
			row["roleNameAr"], row["roleNameEn"] = definition.NameAr, definition.NameEn
		}
		access, e := roleManagedAccountAccess(r.Context(), tx, row["id"].(string))
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		row["applicationAccess"] = access
		row["accessVersion"] = access.Version
		target, _, e := accountTarget(tx, row["id"].(string))
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		// Account controls use the same full, scope-specific dominance check as
		// their mutations. The current page's projected actor cannot describe
		// authority over the target's other independently configured scopes.
		row["canManage"] = accessDominates(a, target)
		app := accountApplication(row["portal"].(string), row["workspaceRole"].(string))
		if core.RequireApplicationLevel(a, app, 1) == nil {
			lock, e := core.ReadDataLock(r.Context(), tx, a, core.DataResource{ApplicationID: app, Type: "user", ID: row["id"].(string)})
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			row["lock"] = lock
		}
	}
	visible := []map[string]any{}
	for _, row := range result {
		if core.RequireApplicationLevel(a, accountApplication(row["portal"].(string), row["workspaceRole"].(string)), 1) == nil {
			visible = append(visible, row)
		}
	}
	result = visible
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, result)
}
func (s *Service) access(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Permissions       *[]string               `json:"permissions,omitempty"`
		Active            *bool                   `json:"active,omitempty"`
		WorkspaceRole     *string                 `json:"workspaceRole,omitempty"`
		SystemRoleID      *string                 `json:"systemRoleId,omitempty"`
		Username          *string                 `json:"username,omitempty"`
		Name              *string                 `json:"name,omitempty"`
		NameEn            *string                 `json:"nameEn,omitempty"`
		Phone             *string                 `json:"phone,omitempty"`
		Email             *string                 `json:"email,omitempty"`
		Address           *string                 `json:"address,omitempty"`
		Identity          *string                 `json:"identity,omitempty"`
		AccessVersion     *int64                  `json:"accessVersion,omitempty"`
		ApplicationAccess *applicationAccessInput `json:"applicationAccess,omitempty"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	id := r.PathValue("id")
	if id == a.ID {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if b.WorkspaceRole != nil && !validWorkspaceRole(*b.WorkspaceRole) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if b.AccessVersion != nil && b.ApplicationAccess != nil && *b.AccessVersion != b.ApplicationAccess.Version {
		core.Fail(w, r, core.E("conflict", 409))
		return
	}
	if b.Name != nil {
		*b.Name = strings.TrimSpace(*b.Name)
		// A name in either language is enough; the primary name is never blank.
		if *b.Name == "" && b.NameEn != nil {
			*b.Name = strings.TrimSpace(*b.NameEn)
		}
		if *b.Name == "" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
	}
	if b.NameEn != nil {
		*b.NameEn = strings.TrimSpace(*b.NameEn)
		if len(*b.NameEn) > 1000 {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
	}
	if b.Email != nil {
		*b.Email = strings.TrimSpace(*b.Email)
		if *b.Email != "" && !validEmail(*b.Email) {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
	}
	if b.Username != nil {
		*b.Username = strings.ToLower(strings.TrimSpace(*b.Username))
		if !validUsername(*b.Username) {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
	}
	ctx := core.WithPermissionResolver(r.Context(), func(tx *sql.Tx) (core.PermissionRequirements, error) {
		target, active, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		_ = target
		if b.Active != nil && active && !*b.Active {
			return core.PermissionRequirements{"users.delete"}, nil
		}
		return core.PermissionRequirements{"users.manage"}, nil
	})
	result, err := s.e.Command(ctx, a, core.Key(r), "user.access", id, b, func(tx *sql.Tx) (any, error) {
		fresh, _, err := accountTarget(tx, a.ID)
		if err != nil {
			return nil, err
		}
		a = fresh
		target, active, err := accountTarget(tx, id)
		if err != nil {
			return nil, err
		}
		if !accessDominates(a, target) {
			return nil, core.E("forbidden", 403)
		}
		nextRole := target.WorkspaceRole
		sourceRoleID, err := core.ResolveSystemRoleID(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		nextRoleID := sourceRoleID
		configuredMembership := false
		if b.WorkspaceRole != nil {
			nextRole = *b.WorkspaceRole
			if nextRole != target.WorkspaceRole {
				nextRoleID = nextRole
			}
		}
		if b.SystemRoleID != nil {
			nextRoleID = *b.SystemRoleID
		}
		if target.Portal == "guardian" && (nextRole != "" || b.ApplicationAccess != nil || b.SystemRoleID != nil) {
			return nil, core.E("invalid_input", 400)
		}
		if target.Portal == "staff" && nextRole != "" {
			source, err := core.ReadSystemRole(r.Context(), tx, sourceRoleID)
			if err != nil {
				return nil, err
			}
			configuredMembership = source.Configured
			if source.Configured && b.ApplicationAccess != nil {
				return nil, core.E("system_role_inherited", 403)
			}
			role, err := core.ReadSystemRole(r.Context(), tx, nextRoleID)
			if err != nil {
				return nil, err
			}
			if role.BaseRole != nextRole {
				return nil, core.E("invalid_input", 400)
			}
			configuredMembership = configuredMembership || role.Configured
			if role.Configured && b.ApplicationAccess != nil {
				return nil, core.E("system_role_inherited", 403)
			}
			if nextRoleID != sourceRoleID {
				if err = canDelegateSystemRole(a, role); err != nil {
					return nil, err
				}
				if (source.Configured || role.Configured) && b.Permissions != nil {
					return nil, core.E("system_role_inherited", 403)
				}
			}
			if nextRoleID != sourceRoleID && b.ApplicationAccess == nil && b.Permissions == nil {
				if !role.Configured {
					b.ApplicationAccess = &applicationAccessInput{Version: 0, Overrides: role.Levels}
				}
			}
		}
		if target.Portal == "staff" && nextRole == "" {
			var shared int
			if err = tx.QueryRow("SELECT COUNT(*) FROM system_roles").Scan(&shared); err != nil {
				return nil, err
			}
			if shared > 0 {
				return nil, core.E("system_role_inherited", 403)
			}
			role, err := core.ReadSystemRole(r.Context(), tx, target.WorkspaceRole)
			if err != nil {
				return nil, err
			}
			if role.Configured {
				return nil, core.E("system_role_inherited", 403)
			}
		}
		minimum := 3
		if b.Active != nil && active && !*b.Active {
			minimum = 5
		}
		for _, app := range []string{accountApplication(target.Portal, target.WorkspaceRole), accountApplication(target.Portal, nextRole)} {
			if err = core.RequireApplicationLevel(a, app, minimum); err != nil {
				return nil, err
			}
		}
		current, err := core.ReadAccountApplicationAccess(r.Context(), tx, id)
		if err != nil {
			return nil, err
		}
		if target.Portal == "guardian" {
			role, err := core.ReadSystemRole(r.Context(), tx, "guardian")
			if err != nil {
				return nil, err
			}
			configuredMembership = role.Configured
		}
		version := current.Version
		if b.WorkspaceRole != nil && nextRole != target.WorkspaceRole && b.ApplicationAccess != nil && b.Permissions == nil && b.AccessVersion != nil {
			b.ApplicationAccess.Version = *b.AccessVersion
		}
		expected := b.AccessVersion
		if b.ApplicationAccess != nil {
			expected = &b.ApplicationAccess.Version
		}
		if (current.Managed || configuredMembership || b.ApplicationAccess != nil || b.Name != nil || b.NameEn != nil || b.Username != nil || b.Phone != nil || b.Email != nil || b.Identity != nil || b.Address != nil) && expected == nil {
			return nil, core.E("conflict", 409)
		}
		if expected != nil && *expected != version {
			return nil, core.E("conflict", 409)
		}
		var raw string
		if err = tx.QueryRow("SELECT permissions FROM users WHERE id=?", id).Scan(&raw); err != nil {
			return nil, err
		}
		var permissions []string
		json.Unmarshal([]byte(raw), &permissions)
		if target.Portal == "staff" && nextRole != "" && b.Permissions != nil {
			role, err := core.ReadSystemRole(r.Context(), tx, nextRoleID)
			if err != nil {
				return nil, err
			}
			if role.Configured && !reflect.DeepEqual(permissions, *b.Permissions) {
				return nil, core.E("system_role_inherited", 403)
			}
		}
		if b.ApplicationAccess != nil {
			if _, err = s.checkProposedAccess(r.Context(), tx, a, *b.ApplicationAccess); err != nil {
				return nil, err
			}
			if err = core.SaveAccountApplicationAccess(r.Context(), tx, id, b.ApplicationAccess.RoleID, b.ApplicationAccess.Overrides, version); err != nil {
				return nil, err
			}
		} else if b.Permissions != nil {
			// Managed editors change authority through the explicit matrix. Keeping
			// the identical legacy set remains compatible with identity-only saves;
			// accepting newly supplied generic grants would discard app boundaries.
			if a.ApplicationLevels != nil && !reflect.DeepEqual(permissions, *b.Permissions) {
				return nil, core.E("forbidden", 403)
			}
			if a.ApplicationLevels != nil && !accessDominates(a, core.Actor{Permissions: *b.Permissions}) {
				return nil, core.E("forbidden", 403)
			}
			if current.Managed && !reflect.DeepEqual(permissions, *b.Permissions) {
				return nil, core.E("invalid_input", 400)
			}
			if !grants(a, currentPermissions(*b.Permissions)) && core.JSON(*b.Permissions) != core.JSON(permissions) {
				return nil, core.E("forbidden", 403)
			}
			for _, p := range *b.Permissions {
				if retiredPermission(p) && !containsPermission(permissions, p) {
					return nil, core.E("forbidden", 403)
				}
			}
			permissions = *b.Permissions
		}
		if target.Portal == "guardian" && len(permissions) > 0 {
			return nil, core.E("invalid_input", 400)
		}
		nextActive := active
		if b.Active != nil {
			nextActive = *b.Active
		}
		if _, err = tx.Exec("UPDATE users SET permissions=?,active=?,username=COALESCE(?,username),name=COALESCE(?,name),name_en=COALESCE(?,name_en),phone=COALESCE(?,phone),email=COALESCE(?,email),address=COALESCE(?,address),identity=COALESCE(?,identity) WHERE id=?", core.JSON(permissions), nextActive, b.Username, b.Name, b.NameEn, b.Phone, b.Email, b.Address, b.Identity, id); err != nil {
			return nil, err
		}
		if b.WorkspaceRole != nil {
			if err = saveWorkspaceRole(tx, id, nextRole); err != nil {
				return nil, err
			}
		}
		if b.SystemRoleID != nil || (b.WorkspaceRole != nil && nextRole != "") {
			if err = saveSystemRoleMembership(r.Context(), tx, id, nextRoleID, nextRole); err != nil {
				return nil, err
			}
		}
		if b.ApplicationAccess == nil {
			if current.Managed {
				err = core.SaveAccountApplicationAccess(r.Context(), tx, id, current.RoleID, current.Overrides, current.Version)
			} else {
				err = core.AdvanceAccountAccessVersion(r.Context(), tx, id, current.Version)
			}
			if err != nil {
				return nil, err
			}
		}

		if active && isAccessAdministrator(target) {
			if err = s.ensureAdministrator(r.Context(), tx); err != nil {
				return nil, err
			}
		}
		if _, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", id); err != nil {
			return nil, err
		}
		return map[string]bool{"updated": true}, nil
	})
	core.Handle(w, r, result, err)
}
func containsPermission(perms []string, p string) bool {
	for _, old := range perms {
		if old == p {
			return true
		}
	}
	return false
}
func (s *Service) ensureAdministrator(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, "SELECT id,name,permissions FROM users WHERE portal='staff' AND active=1")
	if err != nil {
		return err
	}
	actors := []core.Actor{}
	for rows.Next() {
		var a core.Actor
		var raw string
		if err = rows.Scan(&a.ID, &a.Name, &raw); err != nil {
			break
		}
		json.Unmarshal([]byte(raw), &a.Permissions)
		a.Portal = "staff"
		actors = append(actors, a)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return err
	}
	for _, a := range actors {
		if err = core.ApplyApplicationAccess(ctx, tx, &a); err != nil {
			return err
		}
		if a.ApplicationLevels == nil {
			if a.Can("users.manage") && a.Can("settings.manage") {
				return nil
			}
		} else if core.ApplicationLevel(a, "administrators") >= 3 && core.ApplicationLevel(a, "roles") >= 3 {
			return nil
		}
	}
	return core.E("last_administrator_required", 409)
}

func isAccessAdministrator(a core.Actor) bool {
	if a.ApplicationLevels == nil {
		return a.Can("users.manage") && a.Can("settings.manage")
	}
	return core.ApplicationLevel(a, "administrators") >= 3 && core.ApplicationLevel(a, "roles") >= 3
}
