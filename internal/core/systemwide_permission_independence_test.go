package core_test

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

type independenceCommand struct {
	name, action, resource string
	payload                any
	owners                 map[string]int
	settingBefore          any
}

// These are command-authority tests, using transactional markers instead of
// invoking external backup, printing, or account-delivery services. HTTP schema
// validation, real domain mutations, and shared-read projection have separate
// coverage. Every unrelated application remains at its maximum saved level, so
// shared legacy grants cannot accidentally make a denied owner sufficient.
func TestSystemwideCommandsKeepIndependentApplicationAuthority(t *testing.T) {
	cases := []independenceCommand{
		{"local-snapshot", "backup.snapshot", "clinic", nil, map[string]int{"backups-local": 2}, nil},
		{"cloud-configure", "backup.r2.configure", "clinic", nil, map[string]int{"backups-cloud": 3}, nil},
		{"cloud-upload", "backup.r2.upload", "clinic", nil, map[string]int{"backups-cloud": 2}, nil},
		{"recovery-package", "backup.recovery.initialize", "clinic", nil, map[string]int{"recovery-package": 3}, nil},
		{"encrypted-export", "backup.export.snapshot", "clinic", nil, map[string]int{"backup-export": 1}, nil},
		{"create-role", "access_role.create", "", nil, map[string]int{"roles": 2}, nil},
		{"edit-role", "access_role.update", "role", nil, map[string]int{"roles": 3}, nil},
		{"delete-role", "access_role.delete", "role", nil, map[string]int{"roles": 5}, nil},
		{"doctor-role-members", "system_role.update", "doctor", nil, map[string]int{"roles": 3, "team": 3}, nil},
		{"create-team-member", "user.create", "new-team", map[string]any{"portal": "staff", "workspaceRole": "doctor"}, map[string]int{"team": 2}, nil},
		{"create-administrator", "user.create", "new-admin", map[string]any{"portal": "staff", "workspaceRole": "admin"}, map[string]int{"administrators": 2}, nil},
		{"create-family-account", "user.create", "new-guardian", map[string]any{"portal": "guardian"}, map[string]int{"guardians": 2}, nil},
		{"team-credentials", "credential.reissue", "target-team", nil, map[string]int{"team": 3}, nil},
		{"administrator-credentials", "credential.reissue", "target-admin", nil, map[string]int{"administrators": 3}, nil},
		{"family-credentials", "credential.reissue", "target-guardian", map[string]any{"guardianOnly": true}, map[string]int{"guardians": 3}, nil},
		{"promote-team-to-administrator", "user.access", "target-team", map[string]any{"workspaceRole": "admin", "active": true, "permissions": []string{}}, map[string]int{"team": 3, "administrators": 3}, nil},
		{"create-print-template", "print_template.create", "", nil, map[string]int{"print-templates": 2}, nil},
		{"publish-print-template", "print_template.publish", "template", nil, map[string]int{"print-templates": 3}, nil},
		{"upload-print-paper", "print_paper.upload", "", nil, map[string]int{"print-templates": 2}, nil},
		{"print-record", "record.print", "record", nil, map[string]int{"documents": 2}, nil},
		{"notification-policy", "notification.policy.update", "notifications", nil, map[string]int{"notifications": 3}, nil},
		{"publish-clinic-policy", "policy.version", "", map[string]any{"kind": "privacy", "language": "en"}, map[string]int{"policies": 2}, nil},
		{"renew-certificate", "certificate.renew", "server", nil, map[string]int{"system-health": 3}, nil},
		{"cash-payment", "payment.cash", "patient", nil, map[string]int{"payments": 2}, nil},
		{"adjust-charge", "charge.adjust", "charge", nil, map[string]int{"charges": 3}, nil},
		{"request-refund", "refund.request", "payment", nil, map[string]int{"refunds": 2}, nil},
		{"execute-refund", "refund.execute", "refund", nil, map[string]int{"refunds": 3, "payments": 3}, nil},
		{"close-register", "register.close", "register", nil, map[string]int{"payments": 3}, nil},
	}

	// Each active owner of a standalone settings key is exercised through the
	// same command pipeline that protects shared legacy settings.manage routes.
	for _, setting := range []struct{ key, owner, before, after string }{
		{"clinic", "clinic", `{"name":"Before"}`, `{"name":"After"}`},
		{"notifications", "notifications", `{"enabled":false}`, `{"enabled":true}`},
		{"vitals", "vitals", `{"fields":[{"key":"weight","required":false}]}`, `{"fields":[{"key":"weight","required":true}]}`},
		{"growthStandards", "growth-standards", `{"defaultReference":"who"}`, `{"defaultReference":"cdc"}`},
		{"backup", "backups-local", `{"directory":"before"}`, `{"directory":"after"}`},
		{"r2", "backups-cloud", `{"enabled":false}`, `{"enabled":true}`},
		{"registrationSources", "registration-sources", `[{"id":"source","nameEn":"Before"}]`, `[{"id":"source","nameEn":"After"}]`},
	} {
		cases = append(cases, independenceCommand{
			name: "setting-" + setting.owner, action: "settings.update", resource: setting.key,
			payload: map[string]any{"value": core.DecodeJSON([]byte(setting.after))},
			owners:  map[string]int{setting.owner: 3}, settingBefore: core.DecodeJSON([]byte(setting.before)),
		})
	}
	for _, field := range []struct{ key, field, owner string }{
		{"schedule", "opens", "hours"},
		{"schedule", "visitTypes", "visit-types"},
		{"schedule", "dailyLimits", "booking-capacity"},
		{"schedule", "portalLimits", "booking-capacity"},
		{"clinicalMasterData", "medications", "medications"},
		{"clinicalMasterData", "diagnoses", "diagnoses"},
		{"clinicalMasterData", "investigations", "investigations"},
		{"clinicalMasterData", "examinationFields", "examination"},
		{"clinicalMasterData", "clinicalTabs", "clinical-tabs"},
		{"clinicalMasterData", "medicalHistoryFields", "medical-history"},
		{"clinicalMasterData", "vaccinationSchedule", "vaccinations"},
		{"security", "sessionMinutes", "security"},
		{"security", "guardianMessages", "portal-messages"},
	} {
		before := map[string]any{field.field: "before"}
		after := map[string]any{field.field: "after"}
		if field.field == "medicalHistoryFields" {
			before[field.field] = []any{map[string]any{"id": "birth", "type": "text", "nameEn": "Before"}}
			after[field.field] = []any{map[string]any{"id": "birth", "type": "text", "nameEn": "After"}}
		}
		cases = append(cases, independenceCommand{
			name: "shared-setting-" + field.owner, action: "settings.update", resource: field.key,
			payload: map[string]any{"value": after}, owners: map[string]int{field.owner: 3}, settingBefore: before,
		})
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) { exerciseIndependentCommand(t, tc) })
	}
}

func exerciseIndependentCommand(t *testing.T, tc independenceCommand) {
	t.Helper()
	e, db := engine(t)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TABLE independence_effects (id INTEGER PRIMARY KEY, label TEXT NOT NULL)`)
	exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES
	 ('operator','staff','operator','Operator','hash','["*"]','now'),
	 ('target-team','staff','target-team','Team','hash','[]','now'),
	 ('target-admin','staff','target-admin','Administrator','hash','[]','now'),
	 ('target-guardian','guardian','target-guardian','Family','hash','[]','now')`)
	exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES ('operator','assistant'),('target-team','doctor'),('target-admin','admin')`)
	exec(`INSERT INTO account_application_access(user_id,version) VALUES('operator',1)`)
	for _, app := range core.ApplicationCatalog() {
		level := 5
		if app.ReadOnly {
			level = 1
		}
		if minimum, owns := tc.owners[app.ID]; owns {
			level = minimum
		}
		exec(`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('operator',?,?)`, app.ID, level)
	}
	if tc.settingBefore != nil {
		exec(`INSERT INTO settings(key,value,version,updated_at) VALUES(?,?,1,'now')`, tc.resource, core.JSON(tc.settingBefore))
	}
	load := func() core.Actor {
		t.Helper()
		a := core.Actor{ID: "operator", Portal: "staff"}
		if err := core.ApplyApplicationAccess(t.Context(), db, &a); err != nil {
			t.Fatal(err)
		}
		return a
	}
	set := func(id string, level int) {
		t.Helper()
		exec(`UPDATE account_application_overrides SET level=? WHERE user_id='operator' AND application_id=?`, level, id)
	}
	calls := 0
	effect := func(tx *sql.Tx) (any, error) {
		calls++
		if _, err := tx.Exec(`INSERT INTO independence_effects(label) VALUES(?)`, tc.name); err != nil {
			return nil, err
		}
		if tc.settingBefore != nil {
			next := tc.payload.(map[string]any)["value"]
			if _, err := tx.Exec(`UPDATE settings SET value=?,version=version+1 WHERE key=?`, core.JSON(next), tc.resource); err != nil {
				return nil, err
			}
		}
		return map[string]string{"effect": tc.name}, nil
	}
	assertEffects := func(want int) {
		t.Helper()
		if calls != want {
			t.Fatalf("callback calls=%d, want %d", calls, want)
		}
		for _, table := range []string{"independence_effects", "commands", "command_permissions", "command_applications", "command_access", "audit", "outbox"} {
			var count int
			if err := db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != want {
				t.Fatalf("%s rows=%d, want %d: %v", table, count, want, err)
			}
		}
	}
	forbidden := func(actor core.Actor, key string, effects int) {
		t.Helper()
		_, err := e.Command(t.Context(), actor, key, tc.action, tc.resource, tc.payload, effect)
		var typed *core.Error
		if !errors.As(err, &typed) || typed.Code != "forbidden" {
			t.Fatalf("expected forbidden with only sibling authority: %v", err)
		}
		assertEffects(effects)
	}
	owners := make([]string, 0, len(tc.owners))
	for owner := range tc.owners {
		owners = append(owners, owner)
	}
	sort.Strings(owners)
	for _, owner := range owners {
		minimum := tc.owners[owner]
		for denied := 0; denied < minimum; denied++ {
			if denied == 4 {
				continue // not a valid application level
			}
			set(owner, denied)
			forbidden(load(), fmt.Sprintf("denied-%s-%d", owner, denied), 0)
		}
		set(owner, minimum)
	}
	actor := load()
	if _, err := e.Command(t.Context(), actor, "permitted", tc.action, tc.resource, tc.payload, effect); err != nil {
		t.Fatalf("own application levels did not permit the command: %v", err)
	}
	assertEffects(1)
	if _, err := e.Command(t.Context(), actor, "permitted", tc.action, tc.resource, tc.payload, effect); err != nil {
		t.Fatalf("unchanged authority could not replay its receipt: %v", err)
	}
	assertEffects(1)
	for _, owner := range owners {
		minimum := tc.owners[owner]
		for denied := 0; denied < minimum; denied++ {
			if denied == 4 {
				continue // not a valid application level
			}
			set(owner, denied)
			// Keep the original successful request snapshot. Current saved access
			// must reject even a cached response while sibling grants remain high.
			forbidden(actor, "permitted", 1)
		}
		set(owner, minimum)
	}
}
