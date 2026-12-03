package auth

import (
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Operational requests must select the application whose independent matrix
// authorizes the request. Bootstrap and administration keep global authority.
func requestApplicationActor(a core.Actor, r *http.Request) (core.Actor, error) {
	scope := r.Header.Get("X-PraxisRX-Application")
	guardianAccount := guardianPortalAccountRequest(r)
	operational := operationalRequest(r) || guardianAccount
	if scope == "" {
		if a.ApplicationScopesConfigured && operational {
			return a, core.E("forbidden", http.StatusForbidden)
		}
		return a, nil
	}
	projected, err := core.ScopeActor(a, scope)
	if err != nil {
		return a, err
	}
	administrative := strings.HasPrefix(scope, "administration/")
	if (!administrative && accountAdministrationRequest(r) && !guardianAccount) || (administrative && operational && !strings.HasPrefix(r.URL.Path, "/api/v1/staff/print-templates/")) {
		return a, core.E("forbidden", http.StatusForbidden)
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	if (operational || contextualMetadataRequest(path)) && (r.Method != http.MethodGet && r.Method != http.MethodHead) && strings.HasSuffix(scope, "/dashboard") {
		return a, core.E("forbidden", http.StatusForbidden)
	}
	if operational || contextualMetadataRequest(path) {
		return projected, nil
	}
	return a, nil
}

// Reception owns these guardian-only account actions inside its independent portal
// application. Other account routes retain their global administration authority.
func guardianPortalAccountRequest(r *http.Request) bool {
	if !core.GuardianPortalScope(r.Header.Get("X-PraxisRX-Application")) || r.Method != http.MethodPost {
		return false
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	if path == "guardian-accounts" {
		return true
	}
	parts := strings.Split(path, "/")
	return len(parts) == 3 && parts[0] == "guardians" && parts[1] != "" && (parts[2] == "temporary-password" || parts[2] == "active")
}

func accountAdministrationRequest(r *http.Request) bool {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	first, _, _ := strings.Cut(path, "/")
	switch first {
	case "users", "guardian-accounts", "permissions", "system-roles", "access-roles", "access-applications":
		return true
	case "guardians":
		return strings.HasSuffix(path, "/temporary-password") || strings.HasSuffix(path, "/active")
	}
	return false
}

func operationalRequest(r *http.Request) bool {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	first, _, _ := strings.Cut(path, "/")
	if first == "guardians" && (strings.HasSuffix(path, "/temporary-password") || strings.HasSuffix(path, "/active")) {
		return false // Account administration, not patient bindings.
	}
	switch first {
	case "patients", "guardians", "bindings", "appointments", "booking-requests", "patient-visit-history", "visits", "reception", "records", "clinical-profiles", "test-orders", "external-results", "vaccination-encounters", "vaccination-history", "attachments", "print-artifacts", "financial-summary", "payments", "charges", "refunds", "register", "dashboard", "messages":
		return true
	case "print-templates":
		return strings.HasSuffix(path, "/preview")
	}
	return false
}

func contextualMetadataRequest(path string) bool {
	first, _, _ := strings.Cut(path, "/")
	switch first {
	case "clinic-settings", "clinical-master-data", "workflow-settings", "registration-sources", "payment-methods", "growth-standards", "print-templates", "print-paper-assets", "holidays":
		return true
	}
	return false
}

func canDelegateScopes(a core.Actor, scopes map[string]map[string]int) error {
	for scope, levels := range scopes {
		projected, err := core.ScopeActor(a, scope)
		if err != nil {
			return err
		}
		if err = canDelegate(projected, levels); err != nil {
			return core.WithDetails(core.E("delegation_forbidden", 403), map[string]any{"applicationScope": scope})
		}
	}
	return nil
}

// managesWorkAccounts recognizes the built-in administration role, the only
// administration-workspace role with its own scopes. It staffs the doctor and
// reception workspaces without opening them itself.
func managesWorkAccounts(a core.Actor, workspace string) bool {
	return a.Portal == "staff" && a.WorkspaceRole == "admin" && a.ApplicationScopesConfigured &&
		(workspace == "doctor" || workspace == "assistant")
}

// administrationLevels are the grants a work role holds outside the work
// workspaces. Those always stay within the editor's own authority.
func administrationLevels(levels map[string]int) map[string]int {
	out := map[string]int{}
	for id, level := range levels {
		if !core.IsOperationalApplication(id) {
			out[id] = level
		}
	}
	return out
}

// canManageAccount covers one account's details, role, status and password.
// Editing a role's shared permissions still requires full dominance.
func canManageAccount(a, target core.Actor) bool {
	if target.Portal == "staff" && target.ApplicationLevels != nil && managesWorkAccounts(a, target.WorkspaceRole) &&
		core.RequireApplicationLevel(a, "team", 3) == nil {
		return canDelegate(a, administrationLevels(target.ApplicationLevels)) == nil
	}
	return accessDominates(a, target)
}

// canDelegateSystemRole decides whether an account may be given a role.
func canDelegateSystemRole(a core.Actor, role core.SystemRole) error {
	if role.Configured && managesWorkAccounts(a, role.BaseRole) {
		return canDelegate(a, administrationLevels(role.Levels))
	}
	if err := canDelegate(a, delegationBaseLevels(role.Levels, role.ApplicationScopesConfigured)); err != nil {
		return err
	}
	return canDelegateScopes(a, role.ApplicationScopes)
}

func delegationBaseLevels(levels map[string]int, independentlyScoped bool) map[string]int {
	if !independentlyScoped {
		return levels
	}
	out := map[string]int{}
	for id, level := range levels {
		if !core.IsOperationalApplication(id) || id == "guardians" {
			out[id] = level
		}
	}
	return out
}
