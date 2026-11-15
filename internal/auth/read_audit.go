package auth

import (
	"net/http"
	"strings"
)

// Audit admitted sensitive read attempts before handler disclosure. The handler
// still owns object/binding/visibility guards. Search text and bodies never
// enter this resource label; exports/downloads also recheck at delivery.
func sensitiveReadResource(r *http.Request) (string, bool) {
	if r.Method != http.MethodGet {
		return "", false
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/v1/"), "/")
	if len(parts) < 2 || (parts[0] != "staff" && parts[0] != "guardian") {
		return "", false
	}
	switch parts[1] {
	case "patients", "patient-directory", "patient-visit-history", "clinical-profiles", "records", "visits", "appointments", "booking-requests", "reports", "attachments", "print-artifacts", "dashboard", "reception", "payments", "refunds", "charges", "register", "test-orders", "external-results", "guardians", "child-requests", "bindings", "children", "profile":
		resource := parts[0] + ":" + parts[1]
		if id := r.PathValue("id"); id != "" && len(id) <= 128 {
			resource += ":" + id
		}
		return resource, true
	}
	return "", false
}
