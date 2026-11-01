package core

import (
	"context"
	"strings"
)

// ApplicationScopeDefinition identifies one application within one workspace.
// Its permission IDs remain the existing business resources, but their saved
// values belong exclusively to this scope.
type ApplicationScopeDefinition struct {
	ID          string
	Permissions []string
}

func ApplicationScopeCatalog() []ApplicationScopeDefinition {
	patients := []string{"patients", "guardians", "visits"}
	files := []string{"patients", "guardians", "appointments", "visits", "intake", "clinical", "results", "attachments", "documents", "chat", "payments", "charges", "refunds"}
	chat := []string{"patients", "guardians", "visits", "chat", "attachments", "clinical"}
	return []ApplicationScopeDefinition{
		{"doctor/clinical", []string{"patients", "guardians", "appointments", "visits", "intake", "clinical", "results", "attachments", "documents"}},
		{"doctor/patients", append([]string{}, patients...)},
		{"doctor/patient-file", append([]string{}, files...)},
		{"doctor/chat", append([]string{}, chat...)},
		{"reception/reception", []string{"patients", "guardians", "appointments", "visits", "intake", "clinical", "results", "attachments", "payments", "charges", "refunds", "chat"}},
		{"reception/booking-requests", []string{"patients", "guardians", "appointments", "visits", "intake"}},
		{"reception/guardian-portal", append([]string{}, patients...)},
		{"reception/patients", append([]string{}, patients...)},
		{"reception/patient-file", append([]string{}, files...)},
		{"reception/patient-merge", []string{"patients", "guardians"}},
		{"reception/chat", append([]string{}, chat...)},
	}
}

func operationalApplicationIDs() map[string]bool {
	ids := map[string]bool{}
	for _, scope := range ApplicationScopeCatalog() {
		for _, id := range scope.Permissions {
			ids[id] = true
		}
	}
	return ids
}

func IsOperationalApplication(id string) bool {
	return operationalApplicationIDs()[id]
}

func SeedApplicationScopes(levels map[string]int) map[string]map[string]int {
	out := map[string]map[string]int{}
	for _, scope := range ApplicationScopeCatalog() {
		out[scope.ID] = map[string]int{}
		for _, id := range scope.Permissions {
			out[scope.ID][id] = levels[id]
		}
	}
	return out
}

func MergeApplicationScopes(base, updates map[string]map[string]int) map[string]map[string]int {
	out := map[string]map[string]int{}
	for _, source := range []map[string]map[string]int{base, updates} {
		for scope, levels := range source {
			if out[scope] == nil {
				out[scope] = map[string]int{}
			}
			for id, level := range levels {
				out[scope][id] = level
			}
		}
	}
	return out
}

func ValidateApplicationScopes(scopes map[string]map[string]int) error {
	known := map[string]map[string]bool{}
	for _, scope := range ApplicationScopeCatalog() {
		known[scope.ID] = map[string]bool{}
		for _, id := range scope.Permissions {
			known[scope.ID][id] = true
		}
	}
	for scope, levels := range scopes {
		if known[scope] == nil || levels == nil {
			return E("invalid_application_level", 400)
		}
		for id, level := range levels {
			if !known[scope][id] || level < 0 || level > 5 {
				return WithDetails(E("invalid_application_level", 400), map[string]any{"applicationId": id, "applicationScope": scope})
			}
		}
	}
	return nil
}

func readSystemRoleApplicationScopes(ctx context.Context, q AccessQueryer, role *SystemRole) error {
	if role.ID == "guardian" {
		return nil
	}
	_, scopes := SystemRoleGrantTables(role.ID)
	rows, err := q.QueryContext(ctx, "SELECT scope_id,application_id,level FROM "+scopes+" WHERE role_id=?", role.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	stored := map[string]map[string]int{}
	known := map[string]map[string]bool{}
	for _, scope := range ApplicationScopeCatalog() {
		known[scope.ID] = map[string]bool{}
		for _, id := range scope.Permissions {
			known[scope.ID][id] = true
		}
	}
	hasStoredScopes := false
	for rows.Next() {
		var scope, id string
		var level int
		if err := rows.Scan(&scope, &id, &level); err != nil {
			return err
		}
		hasStoredScopes = true
		if !known[scope][id] {
			continue // Inert historical scope rows cannot restore retired apps.
		}
		if stored[scope] == nil {
			stored[scope] = map[string]int{}
		}
		stored[scope][id] = level
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if err := ValidateApplicationScopes(stored); err != nil {
		return err
	}
	role.ApplicationScopesConfigured = hasStoredScopes
	if role.ApplicationScopesConfigured {
		role.ApplicationScopes = MergeApplicationScopes(SeedApplicationScopes(nil), stored)
	} else {
		role.ApplicationScopes = SeedApplicationScopes(role.Levels)
	}
	return nil
}

func aggregateApplicationScopeLevels(levels map[string]int, scopes map[string]map[string]int) map[string]int {
	out := map[string]int{}
	for id, level := range levels {
		out[id] = level
	}
	for id := range operationalApplicationIDs() {
		out[id] = 0
	}
	for scope, permissions := range scopes {
		if IsMessagingScope(scope) {
			continue
		}
		for id, level := range permissions {
			if level > out[id] {
				out[id] = level
			}
		}
	}
	return out
}

// ScopeActor projects an independently saved matrix before both HTTP admission
// and transaction authority. Sibling grants are never used as a fallback.
func ScopeActor(a Actor, scope string) (Actor, error) {
	if scope == "" {
		return a, nil
	}
	var permissions []string
	permissionScope := MessagingPermissionScope(scope)
	for _, definition := range ApplicationScopeCatalog() {
		if definition.ID == permissionScope {
			permissions = definition.Permissions
			break
		}
	}
	dashboard := scope == "doctor/dashboard" || scope == "reception/dashboard"
	administrative := false
	if strings.HasPrefix(scope, "administration/") {
		id := strings.TrimPrefix(scope, "administration/")
		_, known := catalogApplication(id)
		administrative = known && (!operationalApplicationIDs()[id] || id == "guardians")
	}
	if permissions == nil && !dashboard && !administrative {
		return Actor{}, E("forbidden", 403)
	}
	if a.Portal != "staff" || a.ApplicationLevels == nil {
		return a, nil
	}
	scopes := a.ApplicationScopes
	if scopes == nil {
		scopes = SeedApplicationScopes(a.ApplicationLevels)
	}
	projected := map[string]int{}
	for id, level := range a.ApplicationLevels {
		projected[id] = level
	}
	for id := range operationalApplicationIDs() {
		projected[id] = 0
	}
	if administrative {
		base := a.ApplicationBaseLevels
		if base == nil {
			base = a.ApplicationLevels
		}
		projected["guardians"] = base["guardians"]
	}
	for _, id := range permissions {
		projected[id] = scopes[permissionScope][id]
	}
	if IsMessagingScope(scope) {
		base := a.ApplicationBaseLevels
		if base == nil {
			base = a.ApplicationLevels
		}
		projected["chat"] = max(2, base["chat"])
	}
	if dashboard {
		prefix := strings.Split(scope, "/")[0] + "/"
		for candidate, levels := range scopes {
			if strings.HasPrefix(candidate, prefix) && !IsMessagingScope(candidate) {
				for id, level := range levels {
					if level > 0 {
						projected[id] = 1
					}
				}
			}
		}
	}
	a.ApplicationLevels = projected
	a.Permissions = ProjectApplicationPermissions(projected)
	a.ApplicationScope = scope
	return a, nil
}
