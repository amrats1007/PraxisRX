package auth

import (
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"testing"
)

func TestBackupExportAdmissionUsesDedicatedReadOnlyApplication(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	for _, path := range []string{"/api/v1/staff/backups/export", "/api/v1/staff/backups/snapshot"} {
		f.mux.Handle("POST "+path, f.svc.Middleware("backup.manage", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, map[string]bool{"allowed": true}) }))
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "exporter", `{"portal":"staff","username":"exporter","name":"Exporter","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"backup-export":1}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"exporter","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/backups/export", "export", `{}`), 200)
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/backups/snapshot", "no-snapshot", `{}`), 403)
	legacy := f.actor("legacy-backup", "staff", []string{"backup.manage"})
	wantStatus(t, f.request(legacy, "POST", "/api/v1/staff/backups/export", "legacy", `{}`), 200)
}

func TestManagedRoleChangesDoNotRevokeMessagingButInactiveAccountsAreExcluded(t *testing.T) {
	f := fixture(t)
	clinic.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	owner := f.actor("owner", "staff", []string{"*"})
	parent := f.actor("parent", "guardian", []string{})
	if err := EnsureDefaultPolicies(t.Context(), f.db, f.svc.e.Now); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) SELECT 'parent',id,'now' FROM policies WHERE published=1"); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"INSERT INTO patients(id,name,created_at) VALUES('child','Child','now')", "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding','parent','child','parent','owner','now','checked')"} {
		if _, err := f.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	role := f.request(owner, "POST", "/api/v1/staff/access-roles", "chat-role", `{"nameAr":"محادثات","levels":{"chat":3}}`)
	wantStatus(t, role, 200)
	roleID := data(t, role)["id"].(string)
	created := f.request(owner, "POST", "/api/v1/staff/users", "chat-worker", `{"portal":"staff","username":"worker","name":"Managed worker","password":"OriginalPassword123!","applicationAccess":{"version":0,"roleId":"`+roleID+`","overrides":{}}}`)
	wantStatus(t, created, 200)
	workerID := data(t, created)["user"].(map[string]any)["id"].(string)
	recipients := f.request(parent, "GET", "/api/v1/guardian/chat/recipients?patientId=child", "", "")
	wantStatus(t, recipients, 200)
	if !strings.Contains(recipients.Body.String(), workerID) {
		t.Fatalf("managed recipient missing %s", recipients.Body.String())
	}
	threadBody := core.JSON(map[string]any{"title": "Parent discussion", "patientId": "child", "memberIds": []string{workerID}})
	wantStatus(t, f.request(parent, "POST", "/api/v1/guardian/chat", "invite", threadBody), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"worker","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	wantStatus(t, f.request(responseClient(t, login), "GET", "/api/v1/staff/chat/recipients?patientId=child", "", ""), 200)
	if _, err := f.db.Exec("UPDATE users SET permissions='[\"chat.use\"]' WHERE id=?", workerID); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/access-roles/"+roleID, "revoke-chat", `{"version":1,"nameAr":"محادثات","levels":{"chat":0}}`), 200)
	recipients = f.request(parent, "GET", "/api/v1/guardian/chat/recipients?patientId=child", "", "")
	wantStatus(t, recipients, 200)
	if !strings.Contains(recipients.Body.String(), workerID) {
		t.Fatalf("role change revoked intrinsic messaging %s", recipients.Body.String())
	}
	wantStatus(t, f.request(parent, "POST", "/api/v1/guardian/chat", "invite-again", threadBody), 200)
	wantStatus(t, f.request(parent, "POST", "/api/v1/guardian/chat", "invite", threadBody), 200)
	if _, err := f.db.Exec("UPDATE users SET active=0 WHERE id=?", workerID); err != nil {
		t.Fatal(err)
	}
	recipients = f.request(parent, "GET", "/api/v1/guardian/chat/recipients?patientId=child", "", "")
	wantStatus(t, recipients, 200)
	if strings.Contains(recipients.Body.String(), workerID) {
		t.Fatalf("inactive recipient leaked %s", recipients.Body.String())
	}
	wantStatus(t, f.request(parent, "POST", "/api/v1/guardian/chat", "inactive-invite", threadBody), 400)
	wantStatus(t, f.request(parent, "POST", "/api/v1/guardian/chat", "invite", threadBody), 400)
}

func TestManagedClinicalConsumerCanReadOrdersWithoutResultsAdministration(t *testing.T) {
	f := fixture(t)
	clinic.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	if _, err := f.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('child','Child',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "doctor", `{"portal":"staff","username":"doctor","name":"Doctor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"clinical":1}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"doctor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/test-orders?patientId=child", "", ""), 200)
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/stock", "", ""), 404)
}

func TestApplicationRoleHTTPRoundTripAndExplicitDeny(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	role := f.request(admin, "POST", "/api/v1/staff/access-roles", "role-create", `{"nameAr":"فريق","levels":{"patients":3,"visits":2}}`)
	wantStatus(t, role, 200)
	id := data(t, role)["id"].(string)
	body := `{"portal":"staff","username":"managed","name":"Managed","password":"OriginalPassword123!","workspaceRole":"assistant","applicationAccess":{"version":0,"roleId":"` + id + `","overrides":{"patients":0}}}`
	created := f.request(admin, "POST", "/api/v1/staff/users", "managed-create", body)
	wantStatus(t, created, 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"managed","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	levels := data(t, login)["actor"].(map[string]any)["applicationLevels"].(map[string]any)
	if levels["patients"] != float64(0) || levels["visits"] != float64(2) {
		t.Fatalf("bad levels %v", levels)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/access-roles/"+id, "stale-role", `{"version":0,"nameAr":"قديم","levels":{}}`), 409)
	wantStatus(t, f.request(admin, "DELETE", "/api/v1/staff/access-roles/"+id, "used-role", `{"version":1}`), 409)
}

func TestScopedAccountsReadAndWriteIsolation(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	f.actor("admin-target", "staff", []string{})
	_, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('admin-target','admin')")
	if err != nil {
		t.Fatal(err)
	}
	created := f.request(admin, "POST", "/api/v1/staff/users", "scoped", `{"portal":"staff","username":"team-admin","name":"Team admin","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"team":5}}}`)
	wantStatus(t, created, 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"team-admin","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	list := f.request(client, "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, list, 200)
	if strings.Contains(list.Body.String(), `"admin-target"`) {
		t.Fatalf("sibling leaked %s", list.Body.String())
	}
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/users/admin-target/access", core.ID(), `{"active":true,"permissions":[]}`), 403)
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/users/admin-target/application-access", "", ""), 403)
}

func TestManagedEditorCannotControlLegacySiblingGrant(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	f.actor("legacy-broad", "staff", []string{"settings.manage"})
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "editor", `{"portal":"staff","username":"editor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"team":5,"clinic":5}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"editor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	wantStatus(t, f.request(responseClient(t, login), "POST", "/api/v1/staff/users/legacy-broad/access", "deny-broad", `{"active":false,"permissions":[]}`), 403)
}

func TestManagedSettingsReadProjectsSharedKeysAndRejectsSiblingWrite(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	_, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('schedule','{"opens":"09:00","closes":"17:00","days":[0],"visitTypes":[{"id":"secret","nameAr":"Secret"}],"dailyLimits":{"total":9}}',1,'now'),('security','{"staffSessionMinutes":60}',1,'now')`)
	if err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "hours-reader", `{"portal":"staff","username":"hoursreader","name":"Hours reader","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"hours":1}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"hoursreader","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	result := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, result, 200)
	if !strings.Contains(result.Body.String(), `"opens":"09:00"`) || strings.Contains(result.Body.String(), "secret") || strings.Contains(result.Body.String(), "security") || strings.Contains(result.Body.String(), "dailyLimits") {
		t.Fatalf("shared settings leaked %s", result.Body.String())
	}
	wantStatus(t, f.request(client, "PUT", "/api/v1/staff/settings/security", "no-write", `{"version":1,"value":{"staffSessionMinutes":120,"guardianSessionMinutes":60}}`), 403)
}

func TestRoleCannotRemoveLastManagedAdministrator(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('owner','admin')"); err != nil {
		t.Fatal(err)
	}
	role := f.request(owner, "POST", "/api/v1/staff/access-roles", "role", `{"nameAr":"إدارة","levels":{"roles":3,"administrators":3}}`)
	wantStatus(t, role, 200)
	id := data(t, role)["id"].(string)
	tx, err := f.db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = core.SaveAccountApplicationAccess(t.Context(), tx, "owner", id, map[string]int{}, 0); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/access-roles/"+id, "reduce-last", `{"version":1,"nameAr":"إدارة","levels":{"roles":1,"administrators":3}}`), 409)
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, "owner")
	if err != nil || state.Levels["roles"] != 3 || state.Version != 1 {
		t.Fatalf("last admin changed %+v %v", state, err)
	}
	wantStatus(t, f.request(owner, "GET", "/api/v1/staff/auth/me", "", ""), 200)
}

func TestManagedAccountCreationCannotDelegateHigherLevels(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "editor", `{"portal":"staff","username":"editor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"team":2,"patients":2}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"editor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/users", "high-child", `{"portal":"staff","username":"highchild","name":"Child","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"patients":3}}}`), 403)
	var count int
	f.db.QueryRow("SELECT COUNT(*) FROM users WHERE username='highchild'").Scan(&count)
	if count != 0 {
		t.Fatal("delegation failure created account")
	}
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/users", "safe-child", `{"portal":"staff","username":"safechild","name":"Child","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"patients":2}}}`), 200)
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/users", "admin-child", `{"portal":"staff","workspaceRole":"admin","username":"adminchild","name":"Admin child","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{}}}`), 403)
}

func TestManagedDelegationCannotEscapeThroughLegacyPermissionInput(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	f.actor("empty", "staff", []string{})
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "editor", `{"portal":"staff","username":"editor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"team":5,"clinic":3}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"editor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	attempt := f.request(client, "POST", "/api/v1/staff/users", "legacy-child", `{"portal":"staff","username":"legacychild","name":"Legacy child","password":"OriginalPassword123!","permissions":["settings.manage"]}`)
	if attempt.Code < 400 {
		t.Fatalf("legacy creation broadened scoped authority: %s", attempt.Body.String())
	}
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/users/empty/access", "legacy-upgrade", `{"active":true,"permissions":["settings.manage"]}`), 403)
	var raw string
	f.db.QueryRow("SELECT permissions FROM users WHERE id='empty'").Scan(&raw)
	if raw != "[]" {
		t.Fatalf("legacy target broadened %s", raw)
	}
}

func TestLegacyGrantorCannotTurnNoncumulativeGrantsIntoCumulativeLevel(t *testing.T) {
	cases := []struct {
		name   string
		grants []string
	}{
		{"deleteonly", []string{"users.create", "settings.delete"}},
		{"nocreate", []string{"users.create", "settings.manage", "settings.delete", "applications.clinic.open"}},
		{"noedit", []string{"users.create", "settings.create", "settings.delete", "applications.clinic.open"}},
		{"noopen", []string{"users.create", "settings.create", "settings.manage", "settings.delete"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			actor := f.actor("grantor", "staff", tc.grants)
			wantStatus(t, f.request(actor, "POST", "/api/v1/staff/users", "child", `{"portal":"staff","username":"child","name":"Child","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"clinic":5}}}`), 403)
			wantStatus(t, f.request(actor, "POST", "/api/v1/staff/access-roles", "role", `{"nameAr":"دور","levels":{"clinic":5}}`), 403)
		})
	}
}

func TestManagedIdentityVersionAndLegacyPreservation(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	f.actor("old", "staff", []string{"settings.delete"})
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/old/access", "identity", `{"name":"Renamed","accessVersion":0,"active":true}`), 200)
	var raw, name string
	if err := f.db.QueryRow("SELECT permissions,name FROM users WHERE id='old'").Scan(&raw, &name); err != nil {
		t.Fatal(err)
	}
	if raw != `["settings.delete"]` || name != "Renamed" {
		t.Fatalf("legacy identity corrupted %s %s", raw, name)
	}
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, "old")
	if err != nil || state.Managed || state.Version != 1 {
		t.Fatalf("converted legacy %+v %v", state, err)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/old/access", "stale-identity", `{"name":"Stale","accessVersion":0,"active":false}`), 409)
	f.db.QueryRow("SELECT name FROM users WHERE id='old'").Scan(&name)
	if name != "Renamed" {
		t.Fatal("stale identity partially applied")
	}
}

func TestRoleUpdateLiveEffectsRevokesSessionsAndHonorsOverrides(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	role := f.request(admin, "POST", "/api/v1/staff/access-roles", "role", `{"nameAr":"فريق","levels":{"patients":2,"visits":2}}`)
	wantStatus(t, role, 200)
	id := data(t, role)["id"].(string)
	created := f.request(admin, "POST", "/api/v1/staff/users", "member", `{"portal":"staff","username":"member","name":"Member","password":"OriginalPassword123!","applicationAccess":{"version":0,"roleId":"`+id+`","overrides":{"visits":0}}}`)
	wantStatus(t, created, 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"member","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	member := responseClient(t, login)
	updated := f.request(admin, "PUT", "/api/v1/staff/access-roles/"+id, "role-update", `{"version":1,"nameAr":"فريق","levels":{"patients":3,"visits":4}}`)
	wantStatus(t, updated, 200)
	wantStatus(t, f.request(member, "GET", "/api/v1/staff/auth/me", "", ""), 401)
	var userID string
	f.db.QueryRow("SELECT id FROM users WHERE username='member'").Scan(&userID)
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, userID)
	if err != nil || state.Levels["patients"] != 3 || state.Levels["visits"] != 0 || state.Version != 2 {
		t.Fatalf("bad live effect %+v %v", state, err)
	}
}

func TestRoleUpdateLockedAccountRollsBackAllEffects(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	role := f.request(admin, "POST", "/api/v1/staff/access-roles", "role", `{"nameAr":"فريق","levels":{"patients":2}}`)
	wantStatus(t, role, 200)
	id := data(t, role)["id"].(string)
	created := f.request(admin, "POST", "/api/v1/staff/users", "member", `{"portal":"staff","username":"member","name":"Member","password":"OriginalPassword123!","applicationAccess":{"version":0,"roleId":"`+id+`","overrides":{}}}`)
	wantStatus(t, created, 200)
	userID := data(t, created)["user"].(map[string]any)["id"].(string)
	actor := core.Actor{ID: "owner", Portal: "staff", Permissions: []string{"*"}}
	if _, err := f.svc.e.SetDataLock(t.Context(), actor, "lock", core.DataResource{ApplicationID: "team", Type: "user", ID: userID}, 0, true); err != nil {
		t.Fatal(err)
	}
	rejected := f.request(admin, "PUT", "/api/v1/staff/access-roles/"+id, "role-update", `{"version":1,"nameAr":"Changed","levels":{"patients":3}}`)
	if rejected.Code < 400 {
		t.Fatalf("locked assigned account changed: %s", rejected.Body.String())
	}
	var name string
	var version int
	f.db.QueryRow("SELECT name_ar,version FROM access_roles WHERE id=?", id).Scan(&name, &version)
	if name != "فريق" || version != 1 {
		t.Fatalf("partial role save %s %d", name, version)
	}
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, userID)
	if err != nil || state.Levels["patients"] != 2 || state.Version != 1 {
		t.Fatalf("partial account effect %+v %v", state, err)
	}
}
