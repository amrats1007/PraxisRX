package core

import (
	"context"
	"strings"
)

// ApplicationScopeDefinition identifies one application within one workspace.
// An application is granted as a whole: its single level applies equally to
// every business resource it reads or writes, listed in Permissions.
type ApplicationScopeDefinition struct {
	ID          string
	Permissions []string
}

func ApplicationScopeCatalog() []ApplicationScopeDefinition {
	patients := []string{"patients", "guardians", "visits"}
	files := []string{"patients", "guardians", "appointments", "visits", "intake", "clinical", "results", "attachments", "documents", "payments", "charges", "refunds"}
	return []ApplicationScopeDefinition{
		{"doctor/clinical", []string{"patients", "guardians", "appointments", "visits", "intake", "clinical", "results", "attachments", "documents"}},
		{"doctor/patients", append([]string{}, patients...)},
		{"doctor/patient-file", append([]string{}, files...)},
		{"doctor/messages", []string{"messages"}},
		{"reception/reception", []string{"patients", "guardians", "appointments", "visits", "intake", "clinical", "results", "attachments", "payments", "charges", "refunds"}},
		{"reception/booking-requests", []string{"patients", "guardians", "appointments", "visits", "intake"}},
		{"reception/guardian-portal", []string{"patients", "guardians", "visits", "appointments", "intake"}},
		{"reception/patients", append([]string{}, patients...)},
		{"reception/patient-file", append([]string{}, files...)},
		{"reception/patient-merge", []string{"patients", "guardians"}},
		{"reception/messages", []string{"messages"}},
		// The combined clinic workspace. Its clinical application hosts both the
		// reception desk and the examination.
		{"clinic/clinical", append([]string{}, files...)},
		{"clinic/booking-requests", []string{"patients", "guardians", "appointments", "visits", "intake"}},
		{"clinic/guardian-portal", []string{"patients", "guardians", "visits", "appointments", "intake"}},
		{"clinic/patients", append([]string{}, patients...)},
		{"clinic/patient-file", append([]string{}, files...)},
		{"clinic/patient-merge", []string{"patients", "guardians"}},
		{"clinic/messages", []string{"messages"}},
	}
}

// ClinicWorkspace is the combined workflow's workspace. It is granted only by
// an explicit choice in a role, never seeded from the role's other levels.
const ClinicWorkspace = "clinic"

// GuardianPortalScope reports the guardian portal application of the
// reception or the clinic workspace, which owns guardian-only account actions.
func GuardianPortalScope(scope string) bool {
	return scope == "reception/guardian-portal" || scope == ClinicWorkspace+"/guardian-portal"
}

func scopeWorkspace(scope string) string {
	workspace, _, _ := strings.Cut(scope, "/")
	return workspace
}

// ApplicationScopeLevel is the single level an application grants. Saved
// matrices are uniform; older per-resource rows take their highest level.
func ApplicationScopeLevel(levels map[string]int) int {
	level := 0
	for _, value := range levels {
		if value > level {
			level = value
		}
	}
	return level
}

func applicationScopeDefinition(id string) (ApplicationScopeDefinition, bool) {
	for _, scope := range ApplicationScopeCatalog() {
		if scope.ID == id {
			return scope, true
		}
	}
	return ApplicationScopeDefinition{}, false
}

// uniformApplicationScope grants one level to every resource of a scope.
func uniformApplicationScope(scope ApplicationScopeDefinition, level int) map[string]int {
	out := map[string]int{}
	for _, id := range scope.Permissions {
		out[id] = level
	}
	return out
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
	return seedApplicationScopes(levels, false)
}

// SeedAdministratorScopes also opens the clinic workspace, which the fixed
// administrator role holds like every other workspace.
func SeedAdministratorScopes(levels map[string]int) map[string]map[string]int {
	return seedApplicationScopes(levels, true)
}

func seedApplicationScopes(levels map[string]int, clinic bool) map[string]map[string]int {
	out := map[string]map[string]int{}
	for _, scope := range ApplicationScopeCatalog() {
		level := 0
		if !clinic && scopeWorkspace(scope.ID) == ClinicWorkspace {
			out[scope.ID] = uniformApplicationScope(scope, 0)
			continue
		}
		for _, id := range scope.Permissions {
			if levels[id] > level {
				level = levels[id]
			}
		}
		out[scope.ID] = uniformApplicationScope(scope, level)
	}
	return out
}

// MergeApplicationScopes replaces each updated application as a whole and
// keeps every application uniform.
func MergeApplicationScopes(base, updates map[string]map[string]int) map[string]map[string]int {
	out := map[string]map[string]int{}
	for _, source := range []map[string]map[string]int{base, updates} {
		for id, levels := range source {
			if scope, ok := applicationScopeDefinition(id); ok {
				out[id] = uniformApplicationScope(scope, ApplicationScopeLevel(levels))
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
		single := -1
		for id, level := range levels {
			// One level covers the whole application; resources cannot differ.
			if !known[scope][id] || !validApplicationLevel(level) || (single >= 0 && level != single) {
				return WithDetails(E("invalid_application_level", 400), map[string]any{"applicationId": id, "applicationScope": scope})
			}
			single = level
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
		if !known[scope][id] || !validApplicationLevel(level) {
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
	for _, permissions := range scopes {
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
	for _, definition := range ApplicationScopeCatalog() {
		if definition.ID == scope {
			permissions = definition.Permissions
			break
		}
	}
	// The combined clinic workspace's home summarises both workspaces.
	dashboard := scope == "doctor/dashboard" || scope == "reception/dashboard" || scope == ClinicWorkspace+"/dashboard"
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
		projected[id] = scopes[scope][id]
	}
	if dashboard {
		prefix := strings.Split(scope, "/")[0] + "/"
		for candidate, levels := range scopes {
			if strings.HasPrefix(candidate, prefix) {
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
