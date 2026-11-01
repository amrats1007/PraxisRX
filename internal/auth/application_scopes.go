package auth

import (
	"bytes"
	"encoding/json"
	"io"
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
	globalMetadata := false
	if a.ApplicationScopesConfigured {
		metadataOperational, metadataGlobal, err := metadataRequestAuthority(r)
		if err != nil {
			return a, err
		}
		operational = operational || metadataOperational
		globalMetadata = metadataGlobal
	}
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
	if (!administrative && (globalMetadata || accountAdministrationRequest(r) && !guardianAccount)) || (administrative && operational && !strings.HasPrefix(r.URL.Path, "/api/v1/staff/print-templates/")) {
		return a, core.E("forbidden", http.StatusForbidden)
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	if (operational || contextualMetadataRequest(path)) && (r.Method != http.MethodGet && r.Method != http.MethodHead) && strings.HasSuffix(scope, "/dashboard") {
		return a, core.E("forbidden", http.StatusForbidden)
	}
	if !globalMetadata && (operational || contextualMetadataRequest(path)) {
		return projected, nil
	}
	return a, nil
}

// Reception owns these two guardian-only actions inside its independent portal
// application. Other account routes retain their global administration authority.
func guardianPortalAccountRequest(r *http.Request) bool {
	if r.Header.Get("X-PraxisRX-Application") != "reception/guardian-portal" || r.Method != http.MethodPost {
		return false
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	if path == "guardian-accounts" {
		return true
	}
	parts := strings.Split(path, "/")
	return len(parts) == 3 && parts[0] == "guardians" && parts[1] != "" && parts[2] == "temporary-password"
}

func metadataRequestAuthority(r *http.Request) (operational, global bool, err error) {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	if strings.HasPrefix(path, "application-access/") {
		parts := strings.Split(path, "/")
		if len(parts) > 1 && parts[1] == "guardians" {
			return false, true, nil
		}
		return len(parts) > 1 && core.IsOperationalApplication(parts[1]), false, nil
	}
	if path != "data-access" {
		return false, false, nil
	}
	var input core.DataResource
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		input.ApplicationID = r.URL.Query().Get("applicationId")
		input.Type = r.URL.Query().Get("resourceType")
		return core.IsOperationalApplication(input.ApplicationID) && input.Type != "user", input.Type == "user", nil
	}
	if r.Body == nil {
		return false, false, nil
	}
	// This metadata endpoint identifies its resource in the body. Preserve the
	// bytes for its normal strict decoder after deciding whether context is due.
	const limit = 1 << 20
	body, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil || len(body) > limit {
		return false, false, core.E("invalid_input", http.StatusBadRequest)
	}
	r.Body.Close()
	r.Body = io.NopCloser(bytes.NewReader(body))
	if err := json.Unmarshal(body, &input); err != nil {
		return false, false, core.E("invalid_input", http.StatusBadRequest)
	}
	return core.IsOperationalApplication(input.ApplicationID) && input.Type != "user", input.Type == "user", nil
}

func accountAdministrationRequest(r *http.Request) bool {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	first, _, _ := strings.Cut(path, "/")
	switch first {
	case "users", "guardian-accounts", "permissions", "system-roles", "access-roles", "access-applications":
		return true
	case "guardians":
		return strings.HasSuffix(path, "/temporary-password")
	}
	return false
}

func operationalRequest(r *http.Request) bool {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	first, _, _ := strings.Cut(path, "/")
	if first == "guardians" && strings.HasSuffix(path, "/temporary-password") {
		return false // Account credential administration, not patient bindings.
	}
	switch first {
	case "patients", "guardians", "child-requests", "bindings", "appointments", "booking-requests", "patient-visit-history", "visits", "reception", "records", "clinical-profiles", "test-orders", "external-results", "vaccination-encounters", "vaccination-history", "vaccination-recommendations", "chat", "attachments", "print-artifacts", "financial-summary", "payments", "charges", "refunds", "register", "dashboard":
		return true
	case "print-templates":
		return strings.HasSuffix(path, "/preview")
	}
	return false
}

func contextualMetadataRequest(path string) bool {
	first, _, _ := strings.Cut(path, "/")
	switch first {
	case "application-access", "data-access", "clinic-settings", "clinical-master-data", "workflow-settings", "registration-sources", "payment-methods", "growth-standards", "print-templates", "print-paper-assets", "holidays":
		return true
	}
	return false
}

func canDelegateScopes(a core.Actor, scopes map[string]map[string]int) error {
	for scope, levels := range scopes {
		if core.IsMessagingScope(scope) {
			continue
		}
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

func canDelegateSystemRole(a core.Actor, role core.SystemRole) error {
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
