package auth

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
)

// HTTP admission is deliberately independent of shared legacy route grants.
func managedReadAllowed(a core.Actor, r *http.Request) bool {
	if a.ApplicationLevels == nil || r.Method != "GET" && r.Method != "HEAD" {
		return true
	}
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/staff/")
	parts := strings.Split(path, "/")
	apps := []string{}
	switch parts[0] {
	case "notification-settings":
		apps = []string{"notifications"}
	case "access-roles", "system-roles":
		apps = []string{"roles"}
	case "system-role-options":
		apps = []string{"team", "administrators"}
	case "users", "permissions":
		apps = []string{"team", "administrators", "guardians"}
	case "records":
		apps = []string{"clinical"}
	case "external-results", "test-orders":
		// Clinical owns order creation and consumes its saved results; the
		// results application adds its separate capture/correction workflow.
		apps = []string{"results", "clinical"}
	case "visits":
		apps = []string{"visits", "intake", "clinical"}
		if len(parts) == 3 && parts[2] == "timeline" {
			apps = []string{"clinical"}
		}
		if strings.Contains(path, "refund") {
			apps = []string{"refunds"}
		}
		if strings.Contains(path, "observations") {
			apps = []string{"intake", "clinical"}
		}
	case "patients":
		apps = []string{"patients"}
		if len(parts) > 2 {
			switch parts[2] {
			case "history", "clinical-overview":
				apps = []string{"clinical"}
			case "attended-visits":
				apps = []string{"guardians"}
			case "growth":
				apps = []string{"clinical"}
			}
		}
	case "guardians", "bindings":
		apps = []string{"guardians"}
	case "appointments":
		apps = []string{"appointments"}
		if len(parts) == 3 && parts[2] == "timeline" {
			apps = []string{"clinical"}
		}
		if strings.Contains(path, "advance-payments") {
			apps = []string{"payments"}
		}
	case "patient-visit-history":
		if r.URL.Query().Get("context") == "clinical" {
			apps = []string{"clinical"}
		}
	case "reception":
		apps = []string{"appointments", "visits", "intake"}
		if strings.Contains(path, "refund") {
			apps = []string{"refunds"}
		}
	case "payments", "register":
		apps = []string{"payments"}
	case "charges":
		apps = []string{"charges"}
	case "refunds":
		apps = []string{"refunds"}
	case "reports":
		apps = []string{"report-visits", "report-queue", "report-finance", "report-clinical"}
	case "print-templates", "print-paper-assets":
		apps = []string{"print-templates", "documents", "clinical"}
	case "print-artifacts":
		apps = []string{"documents", "clinical"}
	case "backups":
		apps = []string{"backups-local"}
		if len(parts) > 1 && parts[1] == "r2" {
			apps = []string{"backups-cloud"}
		}
	case "health":
		apps = []string{"system-health"}
	case "policies":
		apps = []string{"policies"}
	case "messages":
		apps = []string{"messages"}
	case "growth-standards":
		apps = []string{"growth-standards", "clinical"}
	case "registration-sources":
		apps = []string{"registration-sources", "patients", "appointments", "visits", "intake", "report-visits"}
	case "payment-methods":
		apps = []string{"payment-methods", "patients", "appointments", "visits", "intake", "refunds", "report-visits", "report-finance"}
	case "clinic-settings", "clinical-master-data":
		apps = []string{"clinical", "results", "intake", "print-templates"}
	case "workflow-settings", "dashboard":
		apps = []string{"patients", "visits", "appointments"}
	}
	if len(apps) == 0 {
		return true
	}
	for _, app := range apps {
		if core.ApplicationLevel(a, app) >= 1 {
			return true
		}
	}
	return false
}
func scopedSetting(a core.Actor, key string, value any) (any, bool) {
	if key == "paymentChannels" || key == "refundPolicy" || key == "stock" {
		return nil, false
	}
	if a.ApplicationLevels == nil {
		return value, true
	}
	fields, shared := value.(map[string]any)
	if shared && (key == "schedule" || key == "clinicalMasterData" || key == "security") {
		out := map[string]any{}
		if key == "clinicalMasterData" && (core.ApplicationLevel(a, "medical-history") >= 1 || core.ApplicationLevel(a, "allergy-conditions") >= 1) {
			projected := []any{}
			for _, item := range core.EffectiveMedicalHistoryFields(fields["medicalHistoryFields"]) {
				if core.ApplicationLevel(a, core.MedicalHistoryFieldApplication(item)) >= 1 {
					projected = append(projected, item)
				}
			}
			out["medicalHistoryFields"] = projected
		}
		for field, v := range fields {
			if key == "clinicalMasterData" && field == "medicalHistoryFields" {
				continue
			}
			apps := core.SettingsApplications(key, nil, map[string]any{field: v})
			if len(apps) != 1 {
				continue
			} // Unknown shared fields have no read owner yet.
			for _, app := range apps {
				if core.ApplicationLevel(a, app) >= 1 {
					out[field] = v
					break
				}
			}
		}
		// An investigation creator needs the shared version before their first
		// owned field exists. Expose an empty projection, never denied siblings.
		// Guardian messaging likewise saves into the existing security version.
		return out, len(out) > 0 || key == "clinicalMasterData" && (core.ApplicationLevel(a, "investigations") >= 1 || core.ApplicationLevel(a, "treatment-plans") >= 1) || key == "security" && (core.ApplicationLevel(a, "security") >= 1 || core.ApplicationLevel(a, "portal-messages") >= 1)
	}
	apps := core.SettingsApplications(key, nil, value)
	for _, app := range apps {
		if core.ApplicationLevel(a, app) >= 1 {
			return value, true
		}
	}
	return nil, false
}
