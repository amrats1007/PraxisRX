package core

import (
	"context"
	"database/sql"
)

// Permission names remain exact grants; entering an application is not editing it.
type Application struct {
	ID     string `json:"id"`
	NameAr string `json:"nameAr"`
	NameEn string `json:"nameEn"`
	Edit   string `json:"-"`
	Delete string `json:"-"`
}

func Applications() []Application {
	out := []Application{}
	for _, definition := range applicationDefinitions {
		if !definition.ReadOnly {
			out = append(out, Application{definition.ID, definition.NameAr, definition.NameEn, definition.Edit, definition.Delete})
		}
	}
	return out
}

func ApplicationByID(id string) (Application, bool) {
	for _, app := range Applications() {
		if app.ID == id {
			return app, true
		}
	}
	return Application{}, false
}

func ApplicationPermissions() []string {
	return []string{"patients.delete", "results.delete", "payments.delete", "refunds.delete", "printing.delete", "backup.delete", "attachments.delete", "documents.delete"}

}

// This expansion is migration/preset-only. Runtime checks never expand grants.
func UpgradeApplicationPermissions(previous []string) []string {
	out := append([]string{}, previous...)
	seen := map[string]bool{}
	for _, p := range previous {
		seen[p] = true
	}
	if seen["*"] {
		return out
	}
	add := func(p string) {
		if !seen[p] {
			seen[p] = true
			out = append(out, p)
		}
	}
	// No new hard-delete operation is introduced. New deletion authorities are
	// seeded only for existing full access administrators, never from a domain's
	// edit grant alone. Existing independently assigned grants remain exact.
	fullAdministrator := seen["users.manage"] && seen["users.create"] && seen["users.delete"] && seen["settings.manage"] && seen["settings.create"] && seen["settings.delete"]
	for _, pair := range [][2]string{{"patients.merge", "patients.delete"}, {"results.capture", "results.delete"}, {"payments.record", "payments.delete"}, {"refunds.execute", "refunds.delete"}, {"printing.manage", "printing.delete"}, {"backup.manage", "backup.delete"}, {"attachments.upload", "attachments.delete"}, {"records.print", "documents.delete"}} {
		if fullAdministrator && seen[pair[0]] {
			add(pair[1])
		}
	}
	return out
}

type applicationScopesKey struct{}

func WithApplicationScopes(ctx context.Context, resolve func(*sql.Tx) ([]string, error)) context.Context {
	return context.WithValue(ctx, applicationScopesKey{}, resolve)
}
func resolveApplicationScopes(ctx context.Context, tx *sql.Tx, a Actor, action, resource string, payload any) ([]string, error) {
	if resolve, ok := ctx.Value(applicationScopesKey{}).(func(*sql.Tx) ([]string, error)); ok {
		return resolve(tx)
	}
	return CommandApplications(ctx, tx, a, action, resource, payload)
}

func legacyApplicationScopes(ctx context.Context, a Actor, action, resource string, payload any) ([]string, error) {
	if action == "settings.update" {
		// A missing property in an old full-object save may have deleted a
		// sibling. Its original value is unavailable, so include every owner.
		switch resource {
		case "schedule":
			return []string{"hours", "visit-types", "booking-capacity"}, nil
		case "security":
			return []string{"security", "portal-messages"}, nil
		case "clinicalMasterData":
			return []string{"medications", "diagnoses", "investigations", "examination", "clinical-tabs", "medical-history", "allergy-conditions", "vaccinations", "treatment-plans"}, nil
		}
	}
	return CommandApplications(ctx, nil, a, action, resource, payload)
}

func validateCommandApplicationScopes(ids []string) error {
	for _, id := range ids {
		if _, ok := catalogApplication(id); !ok {
			return E("invalid_application", 400)
		}
	}
	return nil
}
