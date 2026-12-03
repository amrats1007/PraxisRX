package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

type SystemRole struct {
	ID                          string                    `json:"id"`
	NameAr                      string                    `json:"nameAr"`
	NameEn                      string                    `json:"nameEn"`
	Description                 string                    `json:"description"`
	BaseRole                    string                    `json:"baseRole"`
	Protected                   bool                      `json:"protected"`
	Version                     int64                     `json:"version"`
	Configured                  bool                      `json:"configured"`
	Levels                      map[string]int            `json:"levels"`
	ApplicationScopes           map[string]map[string]int `json:"applicationScopes,omitempty"`
	ApplicationScopesConfigured bool                      `json:"applicationScopesConfigured,omitempty"`
	Applications                []ApplicationCatalogEntry `json:"applications"`
}

// Fixed roles follow the current catalog and cannot be edited: administrators
// keep full authority and guardians keep every portal feature (patient bindings
// still decide which children each guardian may see).
func IsFixedSystemRole(id string) bool {
	return id == "admin" || id == "guardian"
}

func IsProtectedSystemRole(id string) bool {
	return IsFixedSystemRole(id)
}

func GuardianApplicationCatalog() []ApplicationCatalogEntry {
	return []ApplicationCatalogEntry{
		{"guardian-children", "الأطفال وبياناتهم", "Children and Demographics", true},
		{"guardian-appointments", "الحجوزات والمواعيد", "Bookings and Appointments", true},
		{"guardian-visits", "الزيارات", "Visits", true},
		{"guardian-records", "السجل الطبي والنتائج", "Medical Records and Results", true},
		{"guardian-documents", "المستندات والتصدير", "Documents and Export", true},
		{"guardian-payments", "المدفوعات والاسترداد", "Payments and Refunds", true},
		{"guardian-messages", "مراسلة العيادة", "Clinic Messages", true},
	}
}

// ManagementRoleID is the editable built-in role of the administration
// workspace. Unlike the fixed administrator it opens no clinical workspace.
const ManagementRoleID = "management"

// IsAdministrationRole reports whether a role's accounts belong to the
// administration workspace.
func IsAdministrationRole(id string) bool {
	return id == "admin" || id == ManagementRoleID
}

func SystemRoleCatalog() []SystemRole {
	return []SystemRole{
		{ID: "doctor", NameAr: "طبيب", NameEn: "Doctor", Description: "Shared clinical staff permissions", Applications: ApplicationCatalog()},
		{ID: "assistant", NameAr: "استقبال", NameEn: "Reception", Description: "Shared reception staff permissions", Applications: ApplicationCatalog()},
		{ID: "admin", NameAr: "مدير النظام", NameEn: "System Administrator", Description: "Shared system administration permissions", Applications: ApplicationCatalog()},
		{ID: ManagementRoleID, BaseRole: "admin", NameAr: "إدارة", NameEn: "Administration", Description: "Shared administration workspace permissions", Applications: ApplicationCatalog()},
		{ID: "guardian", NameAr: "ولي الأمر", NameEn: "Guardian", Description: "Shared guardian portal features; patient bindings remain required", Applications: GuardianApplicationCatalog()},
	}
}

func SystemRoleByID(id string) (SystemRole, bool) {
	for _, role := range SystemRoleCatalog() {
		if role.ID == id {
			return role, true
		}
	}
	return SystemRole{}, false
}

func DefaultSystemRoleLevels(id string) map[string]int {
	levels := map[string]int{}
	if id == "guardian" {
		for _, app := range GuardianApplicationCatalog() {
			levels[app.ID] = 1
		}
		return levels
	}
	if id == "admin" {
		for _, app := range ApplicationCatalog() {
			levels[app.ID] = 5
			if app.ReadOnly {
				levels[app.ID] = 1
			}
		}
		return levels
	}
	if id == ManagementRoleID {
		for _, app := range applicationDefinitions {
			if app.AdministrationID == "" {
				continue
			}
			levels[app.ID] = 5
			if app.ReadOnly {
				levels[app.ID] = 1
			}
		}
		return levels
	}
	for _, scope := range DefaultSystemRoleScopes(id) {
		for app, level := range scope {
			// The global guardians application administers accounts; contact
			// access inside a workspace application must not grant it.
			if level > levels[app] && app != "guardians" {
				levels[app] = level
			}
		}
	}
	return levels
}

// DefaultSystemRoleScopes grants a work role every application of its own
// workspace at the highest level and closes every other workspace. Roles whose
// scopes are derived from their levels return nil.
func DefaultSystemRoleScopes(id string) map[string]map[string]int {
	workspace, ok := map[string]string{"doctor": "doctor", "assistant": "reception", ManagementRoleID: ""}[id]
	if !ok {
		return nil
	}
	out := map[string]map[string]int{}
	for _, scope := range ApplicationScopeCatalog() {
		level := 0
		if scopeWorkspace(scope.ID) == workspace {
			level = 5
		}
		out[scope.ID] = uniformApplicationScope(scope, level)
	}
	return out
}

func ReadSystemRole(ctx context.Context, q AccessQueryer, id string) (SystemRole, error) {
	role, err := readSystemRoleDefinition(ctx, q, id)
	if err != nil {
		return role, err
	}
	role.Levels = DefaultSystemRoleLevels(id)
	_, builtin := SystemRoleByID(id)
	if builtin {
		err = q.QueryRowContext(ctx, "SELECT version FROM system_roles WHERE id=?", id).Scan(&role.Version)
	}
	if IsFixedSystemRole(id) {
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return role, err
		}
		// Fixed roles follow the current catalog; grant rows saved while the
		// guardian role was still editable no longer change portal access.
		role.Configured = err == nil
		if id == "admin" {
			role.ApplicationScopes = SeedAdministratorScopes(role.Levels)
		}
		// These scopes are derived, not independently configured restrictions.
		role.ApplicationScopesConfigured = false
		return role, nil
	}
	if errors.Is(err, sql.ErrNoRows) {
		err = readSystemRoleApplicationScopes(ctx, q, &role)
		if scopes := DefaultSystemRoleScopes(id); scopes != nil && !role.ApplicationScopesConfigured {
			role.ApplicationScopes = scopes
		}
		return role, err
	}
	if err != nil {
		return role, err
	}
	role.Configured = true
	role.Levels = map[string]int{}
	for _, app := range role.Applications {
		role.Levels[app.ID] = 0
	}
	grants, _ := SystemRoleGrantTables(id)
	rows, err := q.QueryContext(ctx, "SELECT application_id,level FROM "+grants+" WHERE role_id=?", id)
	if err != nil {
		return role, err
	}
	defer rows.Close()
	for rows.Next() {
		var app string
		var level int
		if err = rows.Scan(&app, &level); err != nil {
			return role, err
		}
		if _, current := role.Levels[app]; current {
			role.Levels[app] = level
		}
	}
	if err := rows.Err(); err != nil {
		return role, err
	}
	if err := rows.Close(); err != nil {
		return role, err
	}
	err = readSystemRoleApplicationScopes(ctx, q, &role)
	return role, err
}

// Classify before applying a shared matrix, so revocation cannot change a
// legacy account's role on its next request.
func ResolveSystemRoleID(ctx context.Context, q AccessQueryer, userID string) (string, error) {
	var portal, workspace, raw string
	err := q.QueryRowContext(ctx, `SELECT u.portal,COALESCE(w.workspace_role,''),u.permissions FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.id=?`, userID).Scan(&portal, &workspace, &raw)
	if err != nil {
		return "", err
	}
	if portal == "guardian" {
		return "guardian", nil
	}
	var assigned string
	if err := q.QueryRowContext(ctx, "SELECT role_id FROM system_role_memberships WHERE user_id=?", userID).Scan(&assigned); err == nil {
		return assigned, nil
	} else if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	if workspace != "" {
		return workspace, nil
	}
	var permissions []string
	if err = json.Unmarshal([]byte(raw), &permissions); err != nil {
		return "", err
	}
	legacy := Actor{Portal: portal, Permissions: permissions}
	state, err := ReadAccountApplicationAccess(ctx, q, userID)
	if err != nil {
		return "", err
	}
	if state.Managed {
		legacy.ApplicationLevels = state.Levels
	}
	if (!state.Managed && legacy.Can("users.manage") && legacy.Can("settings.manage")) || state.Managed && ApplicationLevel(legacy, "administrators") >= 3 && ApplicationLevel(legacy, "roles") >= 3 {
		return "admin", nil
	}
	if ApplicationLevel(legacy, "clinical") > 0 {
		return "doctor", nil
	}
	return "assistant", nil
}

func ValidateSystemRoleLevels(id string, levels map[string]int) error {
	if id != "guardian" {
		return ValidateApplicationLevels(levels)
	}
	known := map[string]bool{}
	for _, app := range GuardianApplicationCatalog() {
		known[app.ID] = true
	}
	for app, level := range levels {
		if !known[app] || level < 0 || level > 1 {
			return E("invalid_application_level", 400)
		}
	}
	return nil
}

// Guardian features are a separate namespace. They never project staff grants.
func GuardianRouteFeature(path string) string {
	if _, target, ok := strings.Cut(path, " "); ok {
		path = target
	}
	path = strings.TrimPrefix(path, "/api/v1/guardian/")
	first, _, _ := strings.Cut(path, "/")
	switch first {
	case "children", "bindings":
		return "guardian-children"
	case "appointments", "booking-requests", "availability", "holidays", "schedule":
		return "guardian-appointments"
	case "queue":
		return "guardian-queue"
	case "visits":
		return "guardian-visits"
	case "records":
		if strings.Contains(path, "export") {
			return "guardian-documents"
		}
		return "guardian-records"
	case "test-orders", "external-results", "clinical-profiles", "growth", "vaccinations":
		return "guardian-records"
	case "print-artifacts", "documents":
		return "guardian-documents"
	case "charges", "refunds", "payments", "financial-summary":
		return "guardian-payments"
	case "messages":
		return "guardian-messages"
	}
	return ""
}
func RequireGuardianFeature(a Actor, path string) error {
	if a.Portal == "guardian" && a.ApplicationLevels != nil {
		if strings.Contains(path, "/api/v1/guardian/attachments") {
			features := []string{"guardian-payments"}
			if strings.HasPrefix(path, "GET ") || strings.HasPrefix(path, "HEAD ") {
				features = append(features, "guardian-records")
			}
			for _, feature := range features {
				if a.ApplicationLevels[feature] >= 1 {
					return nil
				}
			}
			return E("forbidden", 403)
		}
		if path == "GET /api/v1/guardian/children" || path == "HEAD /api/v1/guardian/children" {
			for _, feature := range []string{"guardian-children", "guardian-appointments", "guardian-records", "guardian-documents", "guardian-payments"} {
				if a.ApplicationLevels[feature] >= 1 {
					return nil
				}
			}
		}
		feature := GuardianRouteFeature(path)
		if feature != "" && a.ApplicationLevels[feature] < 1 {
			return E("forbidden", 403)
		}
	}
	return nil
}

type guardianRouteKey struct{}

func WithGuardianRoute(ctx context.Context, path string) context.Context {
	return context.WithValue(ctx, guardianRouteKey{}, path)
}
func guardianRoute(ctx context.Context) string {
	path, _ := ctx.Value(guardianRouteKey{}).(string)
	return path
}
