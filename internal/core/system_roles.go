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

func IsFixedSystemRole(id string) bool {
	return id == "admin"
}

func IsProtectedSystemRole(id string) bool {
	return IsFixedSystemRole(id) || id == "guardian"
}

func GuardianApplicationCatalog() []ApplicationCatalogEntry {
	return []ApplicationCatalogEntry{
		{"guardian-children", "الأطفال وبياناتهم", "Children and demographics", true},
		{"guardian-appointments", "الحجوزات والمواعيد", "Bookings and appointments", true},
		{"guardian-records", "السجل الطبي والنتائج", "Medical records and results", true},
		{"guardian-documents", "المستندات والتصدير", "Documents and export", true},
		{"guardian-payments", "المدفوعات والاسترداد", "Payments and refunds", true},
		{"guardian-chat", "المحادثات", "Conversations", true},
	}
}

func SystemRoleCatalog() []SystemRole {
	return []SystemRole{
		{ID: "doctor", NameAr: "طبيب", NameEn: "Doctor", Description: "Shared clinical staff permissions", Applications: ApplicationCatalog()},
		{ID: "assistant", NameAr: "استقبال", NameEn: "Reception", Description: "Shared reception staff permissions", Applications: ApplicationCatalog()},
		{ID: "admin", NameAr: "مدير النظام", NameEn: "System administrator", Description: "Shared system administration permissions", Applications: ApplicationCatalog()},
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
	if id == "doctor" {
		for _, app := range []string{"patients", "appointments", "visits", "intake", "clinical", "results", "attachments", "documents", "chat"} {
			levels[app] = 3
		}
		for _, app := range []string{"report-visits", "report-clinical"} {
			levels[app] = 1
		}
		return levels
	}
	if id == "assistant" {
		for _, app := range []string{"patients", "guardians", "appointments", "visits", "intake", "payments", "charges", "chat"} {
			levels[app] = 3
		}
		levels["refunds"] = 2
		levels["report-visits"] = 1
		levels["report-queue"] = 1
	}
	return levels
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
	guardianCustomized := false
	if id == "guardian" && err == nil {
		if e := q.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM system_role_customizations WHERE role_id=?)", id).Scan(&guardianCustomized); e != nil {
			return role, e
		}
	}
	if IsFixedSystemRole(id) || id == "guardian" && !guardianCustomized {
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return role, err
		}
		// Administrator authority follows the current catalog. Guardian roles
		// retain their effective defaults until explicitly saved in the editor;
		// obsolete grant rows must not silently revoke existing portal access.
		role.Configured = err == nil
		if id == "admin" {
			role.ApplicationScopes = SeedApplicationScopes(role.Levels)
		}
		// These scopes are derived, not independently configured restrictions.
		role.ApplicationScopesConfigured = false
		return role, nil
	}
	if errors.Is(err, sql.ErrNoRows) {
		err = readSystemRoleApplicationScopes(ctx, q, &role)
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
	case "chat", "attachments":
		return "guardian-chat"
	}
	return ""
}
func RequireGuardianFeature(a Actor, path string) error {
	if a.Portal == "guardian" && a.ApplicationLevels != nil {
		if strings.Contains(path, "/api/v1/guardian/attachments") {
			features := []string{"guardian-chat", "guardian-payments"}
			if strings.HasPrefix(path, "GET ") || strings.HasPrefix(path, "HEAD ") {
				features = append(features, "guardian-records")
			}
			for _, feature := range features {
				if (feature == "guardian-chat" && MessagingAvailable(a)) || a.ApplicationLevels[feature] >= 1 {
					return nil
				}
			}
			return E("forbidden", 403)
		}
		if path == "GET /api/v1/guardian/children" || path == "HEAD /api/v1/guardian/children" {
			for _, feature := range []string{"guardian-children", "guardian-appointments", "guardian-records", "guardian-documents", "guardian-payments", "guardian-chat"} {
				if (feature == "guardian-chat" && MessagingAvailable(a)) || a.ApplicationLevels[feature] >= 1 {
					return nil
				}
			}
		}
		feature := GuardianRouteFeature(path)
		if feature != "" && a.ApplicationLevels[feature] < 1 && !(feature == "guardian-chat" && MessagingAvailable(a)) {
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
