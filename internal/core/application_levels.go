package core

import (
	"context"
	"database/sql"
	"errors"
	"sort"
	"strings"
)

// AccessQueryer permits the same resolution within an HTTP read or a command's
// transaction. A nil ApplicationLevels map is always an unconverted legacy actor.
type AccessQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type ApplicationCatalogEntry struct {
	ID       string `json:"id"`
	NameAr   string `json:"nameAr"`
	NameEn   string `json:"nameEn"`
	ReadOnly bool   `json:"readOnly"`
}

func ApplicationCatalog() []ApplicationCatalogEntry {
	out := make([]ApplicationCatalogEntry, 0, len(applicationDefinitions))
	for _, app := range applicationDefinitions {
		out = append(out, ApplicationCatalogEntry{app.ID, app.NameAr, app.NameEn, app.ReadOnly})
	}
	return out
}

type applicationGrants struct{ read, create, edit, remove string }

// The projection admits an existing HTTP handler only. Independently checked
// application levels prevent a shared route grant from authorizing sibling apps.
func grantsForApplication(id string) applicationGrants {
	switch id {
	case "team", "administrators", "roles":
		return applicationGrants{"users.read", "users.create", "users.manage", "users.delete"}
	case "patients":
		return applicationGrants{"patients.read", "patients.create", "patients.register|patients.merge", "patients.delete"}
	case "guardians":
		return applicationGrants{"guardians.read", "guardians.create", "guardians.manage", "guardians.delete"}
	case "appointments":
		return applicationGrants{"appointments.read", "appointments.create", "appointments.manage|appointments.review", "appointments.delete"}
	case "visits":
		return applicationGrants{"visits.read|queue.read", "visits.create", "visits.manage|queue.manage|visits.finish", "visits.delete"}
	case "intake":
		return applicationGrants{"visits.intake.read", "visits.intake.create", "visits.intake", "visits.intake.delete"}
	case "clinical":
		return applicationGrants{"clinical.read|records.read", "clinical.create", "clinical.write", "clinical.delete"}
	case "results":
		return applicationGrants{"results.read", "results.create", "results.capture", "results.delete"}
	case "payments", "charges":
		return applicationGrants{"payments.read", "payments.create", "payments.record", "payments.delete"}
	case "refunds":
		return applicationGrants{"refunds.read", "refunds.request", "refunds.approve|refunds.execute", "refunds.delete"}
	case "print-templates":
		return applicationGrants{"printing.read", "printing.create", "printing.manage", "printing.delete"}
	case "backups-local", "backups-cloud", "recovery-package":
		return applicationGrants{"backup.read", "backup.create", "backup.manage", "backup.delete"}
	case "chat":
		return applicationGrants{"chat.use", "chat.create", "chat.create", "chat.delete"}
	case "attachments":
		return applicationGrants{"records.read", "attachments.upload", "attachments.upload", "attachments.delete"}
	case "documents":
		return applicationGrants{"records.read", "records.print", "records.print", "documents.delete"}
	case "report-visits", "report-queue", "report-finance", "report-clinical":
		return applicationGrants{read: "reports.read"}
	case "system-health":
		return applicationGrants{read: "settings.read", edit: "settings.manage"}
	case "backup-export":
		return applicationGrants{read: "backup.read"}
	default:
		if _, ok := ApplicationByID(id); ok {
			return applicationGrants{"settings.read", "settings.create", "settings.manage", "settings.delete"}
		}
	}
	return applicationGrants{}
}

func catalogApplication(id string) (ApplicationCatalogEntry, bool) {
	for _, app := range ApplicationCatalog() {
		if app.ID == id {
			return app, true
		}
	}
	return ApplicationCatalogEntry{}, false
}

func ValidateApplicationLevels(levels map[string]int) error {
	for id, level := range levels {
		app, ok := catalogApplication(id)
		if !ok || level < 0 || level > 5 || app.ReadOnly && level > 1 {
			return WithDetails(E("invalid_application_level", 400), map[string]any{"applicationId": id})
		}
	}
	return nil
}

func RequireApplicationLevel(a Actor, id string, minimum int) error {
	app, ok := catalogApplication(id)
	if !ok || minimum < 1 || minimum > 5 || app.ReadOnly && minimum > 1 || a.Restricted {
		return E("forbidden", 403)
	}
	if id == "chat" && minimum <= 2 && MessagingAvailable(a) {
		return nil
	}
	if a.ApplicationLevels != nil {
		if a.ApplicationLevels[id] >= minimum {
			return nil
		}
		return WithDetails(E("forbidden", 403), map[string]any{"applicationId": id, "requiredLevel": minimum})
	}
	grants := grantsForApplication(id)
	if app, ok := ApplicationByID(id); ok {
		// Preserve exact old alternate clinical grants for intake/results. The
		// managed route projection deliberately remains app-specific above.
		grants.edit = app.Edit
		grants.remove = app.Delete
		if id == "intake" || id == "results" {
			grants.create += "|clinical.create"
		}
	}
	var expression string
	switch minimum {
	case 1:
		expression = grants.read + "|" + grants.create + "|" + grants.edit + "|" + grants.remove
	case 2:
		expression = grants.create
	case 3:
		expression = grants.edit
	case 4:
		if a.Can("applications."+id+".open") && CanAny(a, grants.remove) {
			return nil
		}
		return E("forbidden", 403)
	case 5:
		expression = grants.remove
	}
	if id == "chat" && minimum > 2 {
		for _, permission := range strings.Split(expression, "|") {
			if permission != "" && a.HasAssignedPermission(permission) {
				return nil
			}
		}
		return E("forbidden", 403)
	}
	if expression != "" && CanAny(a, expression) {
		return nil
	}
	return E("forbidden", 403)
}

// For a legacy actor this is a presentation/admission value, never authority to
// perform operations at lower levels: those still require exact old grants.
func ApplicationLevel(a Actor, id string) int {
	if _, ok := catalogApplication(id); !ok {
		return 0
	}
	if a.Restricted {
		return 0
	}
	if a.ApplicationLevels != nil {
		if id == "chat" && MessagingAvailable(a) && a.ApplicationLevels[id] < 2 {
			return 2
		}
		return a.ApplicationLevels[id]
	}
	for level := 5; level >= 1; level-- {
		if RequireApplicationLevel(a, id, level) == nil {
			return level
		}
	}
	return 0
}

type AccountApplicationAccess struct {
	Managed   bool           `json:"managed"`
	Version   int64          `json:"version"`
	RoleID    string         `json:"roleId"`
	RoleName  string         `json:"roleName"`
	Overrides map[string]int `json:"overrides"`
	Levels    map[string]int `json:"levels"`
}

func ReadAccountApplicationAccess(ctx context.Context, q AccessQueryer, userID string) (AccountApplicationAccess, error) {
	out := AccountApplicationAccess{Overrides: map[string]int{}, Levels: map[string]int{}}
	err := q.QueryRowContext(ctx, `SELECT a.version,COALESCE(a.role_id,''),COALESCE(r.name_ar,'') FROM account_application_access a LEFT JOIN access_roles r ON r.id=a.role_id WHERE a.user_id=?`, userID).Scan(&out.Version, &out.RoleID, &out.RoleName)
	if errors.Is(err, sql.ErrNoRows) {
		err = q.QueryRowContext(ctx, `SELECT version FROM account_access_versions WHERE user_id=?`, userID).Scan(&out.Version)
		if errors.Is(err, sql.ErrNoRows) {
			return out, nil
		}
		return out, err
	}
	if err != nil {
		return out, err
	}
	out.Managed = true
	if out.RoleID != "" {
		rows, err := q.QueryContext(ctx, `SELECT application_id,level FROM access_role_grants WHERE role_id=?`, out.RoleID)
		if err != nil {
			return out, err
		}
		for rows.Next() {
			var id string
			var level int
			if err = rows.Scan(&id, &level); err != nil {
				rows.Close()
				return out, err
			}
			// Preserve retired grants in storage without applying them to accounts.
			if IsCurrentApplication(id) {
				out.Levels[id] = level
			}
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return out, err
		}
	}
	rows, err := q.QueryContext(ctx, `SELECT application_id,level FROM account_application_overrides WHERE user_id=?`, userID)
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var id string
		var level int
		if err = rows.Scan(&id, &level); err != nil {
			rows.Close()
			return out, err
		}
		if IsCurrentApplication(id) {
			out.Overrides[id] = level
			out.Levels[id] = level
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, err
	}
	if err = ValidateApplicationLevels(out.Levels); err != nil {
		return out, err
	}
	return out, nil
}

func SaveAccountApplicationAccess(ctx context.Context, tx *sql.Tx, userID, roleID string, overrides map[string]int, version int64) error {
	if version < 0 {
		return E("invalid_input", 400)
	}
	if err := ValidateApplicationLevels(overrides); err != nil {
		return err
	}
	if roleID != "" {
		var found int
		if err := tx.QueryRowContext(ctx, `SELECT 1 FROM access_roles WHERE id=?`, roleID).Scan(&found); errors.Is(err, sql.ErrNoRows) {
			return E("not_found", 404)
		} else if err != nil {
			return err
		}
	}
	previous, err := ReadAccountApplicationAccess(ctx, tx, userID)
	if err != nil {
		return err
	}
	if previous.Version != version {
		return E("conflict", 409)
	}
	var linked any
	if roleID != "" {
		linked = roleID
	}
	if previous.Managed {
		result, err := tx.ExecContext(ctx, `UPDATE account_application_access SET role_id=?,version=version+1 WHERE user_id=? AND version=?`, linked, userID, version)
		if err != nil {
			return err
		}
		changed, err := result.RowsAffected()
		if err != nil {
			return err
		}
		if changed != 1 {
			return E("conflict", 409)
		}
	} else {
		if _, err = tx.ExecContext(ctx, `INSERT INTO account_application_access(user_id,role_id,version) VALUES(?,?,?)`, userID, linked, version+1); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM account_access_versions WHERE user_id=?`, userID); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM account_application_overrides WHERE user_id=?`, userID); err != nil {
		return err
	}
	ids := make([]string, 0, len(overrides))
	for id := range overrides {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		if _, err = tx.ExecContext(ctx, `INSERT INTO account_application_overrides(user_id,application_id,level) VALUES(?,?,?)`, userID, id, overrides[id]); err != nil {
			return err
		}
	}
	return nil
}

// AdvanceAccountAccessVersion versions identity-only legacy saves without
// silently installing a matrix or expanding the account's exact old grants.
func AdvanceAccountAccessVersion(ctx context.Context, tx *sql.Tx, userID string, version int64) error {
	state, err := ReadAccountApplicationAccess(ctx, tx, userID)
	if err != nil {
		return err
	}
	if state.Managed {
		return E("invalid_input", 400)
	}
	if version != state.Version {
		return E("conflict", 409)
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO account_access_versions(user_id,version) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET version=excluded.version`, userID, version+1)
	return err
}

func ApplyApplicationAccess(ctx context.Context, q AccessQueryer, a *Actor) error {
	a.ApplicationBaseLevels = nil
	a.ApplicationScopes = nil
	a.ApplicationScopesConfigured = false
	a.ApplicationScope = ""
	if a.Portal == "guardian" {
		role, err := ReadSystemRole(ctx, q, "guardian")
		if err != nil {
			return err
		}
		a.Permissions = []string{}
		a.ApplicationLevels = role.Levels
		return nil
	}
	if a.Portal != "staff" {
		return nil
	}
	state, err := ReadAccountApplicationAccess(ctx, q, a.ID)
	if err != nil {
		return err
	}
	roleID, err := ResolveSystemRoleID(ctx, q, a.ID)
	if err != nil {
		return err
	}
	role, err := ReadSystemRole(ctx, q, roleID)
	if err != nil {
		return err
	}
	a.WorkspaceRole = role.BaseRole
	a.RoleNameAr, a.RoleNameEn = role.NameAr, role.NameEn
	if role.Configured {
		state.Managed = true
		state.Levels = role.Levels
		a.ApplicationBaseLevels = make(map[string]int, len(role.Levels))
		for id, level := range role.Levels {
			a.ApplicationBaseLevels[id] = level
		}
		a.ApplicationScopes = role.ApplicationScopes
		a.ApplicationScopesConfigured = role.ApplicationScopesConfigured
		if role.ApplicationScopesConfigured {
			state.Levels = aggregateApplicationScopeLevels(state.Levels, role.ApplicationScopes)
			// The global guardians application also owns account administration.
			// Contact access within a work application must not grant that authority.
			state.Levels["guardians"] = a.ApplicationBaseLevels["guardians"]
		}
	}
	if !state.Managed {
		a.ApplicationLevels = nil
		return nil
	}
	a.ApplicationLevels = state.Levels
	a.Permissions = ProjectApplicationPermissions(state.Levels)
	return nil
}

func ProjectApplicationPermissions(levels map[string]int) []string {
	grants := map[string]bool{}
	add := func(expression string) {
		for _, p := range strings.Split(expression, "|") {
			if p != "" {
				grants[p] = true
			}
		}
	}
	for id, level := range levels {
		spec := grantsForApplication(id)
		if level >= 1 {
			add(spec.read)
		}
		if level >= 2 {
			add(spec.create)
		}
		if level >= 3 {
			add(spec.edit)
		}
		if level >= 4 {
			add("applications." + id + ".open")
		}
		if level >= 5 {
			add(spec.remove)
		}
	}
	permissions := make([]string, 0, len(grants))
	for grant := range grants {
		permissions = append(permissions, grant)
	}
	sort.Strings(permissions)
	return permissions
}
