package auth

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Existing installation-wide closures remain transition fixtures; new HTTP
// clients cannot create these states after resource locking replaces them.
func seedLegacyApplicationClosure(t *testing.T, f *authFixture, id string) {
	t.Helper()
	if _, err := f.db.Exec("INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES(?,1,1,'legacy','now')", id); err != nil {
		t.Fatal(err)
	}
}

func TestApplicationHTTPReadOnlyCloseOpenAndIndependentSettings(t *testing.T) {
	f := fixture(t)
	reader := f.actor("reader", "staff", []string{"settings.read"})
	editor := f.actor("editor", "staff", []string{"settings.manage"})
	opener := f.actor("opener", "staff", []string{"applications.vitals.open"})
	admin := f.actor("admin", "staff", []string{"settings.manage", "settings.create", "settings.delete", "applications.vitals.open"})
	old := `{"fields":[{"key":"chiefComplaint","required":true},{"key":"weight","unit":"kg","nameAr":"الوزن","required":false}]}`
	next := `{"fields":[{"key":"chiefComplaint","required":true},{"key":"weight","unit":"kg","nameAr":"وزن المريض","required":false}]}`
	f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,'now')`, old)
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/settings", "", ""), 200)
	wantStatus(t, f.request(reader, "POST", "/api/v1/staff/application-access/vitals/close", "reader-close", `{"version":0}`), 410)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "original", `{"version":1,"value":`+next+`}`), 200)
	wantStatus(t, f.request(editor, "POST", "/api/v1/staff/application-access/vitals/close", "close", `{"version":0}`), 410)
	if _, err := f.db.Exec("INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('vitals',1,1,'legacy','now')"); err != nil {
		t.Fatal(err)
	}
	// Reads survive closure; both direct mutation and confirmed-command replay are blocked.
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/settings", "", ""), 200)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "original", `{"version":1,"value":`+next+`}`), 423)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "new", `{"version":2,"value":`+old+`}`), 423)
	wantStatus(t, f.request(editor, "POST", "/api/v1/staff/application-access/vitals/open", "editor-open", `{"version":1}`), 403)
	wantStatus(t, f.request(opener, "POST", "/api/v1/staff/application-access/vitals/open", "opener-open", `{"version":1}`), 403)
	state := f.request(reader, "GET", "/api/v1/staff/application-access", "", "")
	wantStatus(t, state, 200)
	var response struct {
		Data []core.ApplicationState `json:"data"`
	}
	if err := json.Unmarshal(state.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	for _, v := range response.Data {
		if v.ID == "vitals" && (!v.Closed || v.CanClose || v.CanOpen) {
			t.Fatalf("reader state %+v", v)
		}
	}
	// A different application remains independently writable.
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/security", "unrelated", `{"version":0,"value":{"sessionMinutes":30}}`), 200)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/application-access/vitals/open", "admin-open", `{"version":1}`), 200)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "new-save", `{"version":2,"value":`+old+`}`), 200)
}

func TestClosedSharedSettingsSiblingDoesNotBlockIndependentCatalog(t *testing.T) {
	f := fixture(t)
	a := f.actor("admin", "staff", []string{"settings.manage", "settings.create", "settings.delete"})
	old := `{"medications":[{"id":"med","nameAr":"Medicine","nameEn":"Medicine","enabled":true}],"diagnoses":[],"allergens":[],"investigations":[],"medicalHistoryFields":[]}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, old); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(a, "POST", "/api/v1/staff/application-access/diagnoses/close", "close-diagnoses", `{"version":0}`), 410)
	if _, err := f.db.Exec("INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('diagnoses',1,1,'legacy','now')"); err != nil {
		t.Fatal(err)
	}
	var next map[string]any
	json.Unmarshal([]byte(old), &next)
	next["medications"].([]any)[0].(map[string]any)["nameEn"] = "Updated medicine"
	body := core.JSON(map[string]any{"version": 1, "value": next})
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/clinicalMasterData", "medicine-only", body), 200)
	next["diagnoses"] = []any{map[string]any{"id": "diagnosis", "nameAr": "Diagnosis", "nameEn": "Diagnosis", "enabled": true}}
	body = core.JSON(map[string]any{"version": 2, "value": next})
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/clinicalMasterData", "mixed-closed", body), 423)
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='clinicalMasterData'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	json.Unmarshal([]byte(raw), &stored)
	if version != 2 || len(stored["diagnoses"].([]any)) != 0 {
		t.Fatal("closed sibling mutated")
	}
	// Resubmitting unchanged shared data is a no-op, including its version.
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/clinicalMasterData", "unchanged", core.JSON(map[string]any{"version": 2, "value": stored})), 200)
	if err := f.db.QueryRow(`SELECT version FROM settings WHERE key='clinicalMasterData'`).Scan(&version); err != nil || version != 2 {
		t.Fatalf("no-op version %d %v", version, err)
	}
}

func TestGuardianApplicationClosureBlocksPublicRegistrationAndOwnProfileWrites(t *testing.T) {
	f := fixture(t)
	permissions := []string{"guardians.manage", "guardians.delete", "applications.guardians.open"}
	f.actor("admin", "staff", permissions)
	g := f.actor("guardian", "guardian", nil)
	a := core.Actor{ID: "admin", Portal: "staff", Permissions: permissions}
	if _, err := f.svc.e.SetApplicationClosed(t.Context(), a, "close-guardians", "guardians", 0, true); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(g, "GET", "/api/v1/guardian/profile", "", ""), 200)
	profile := `{"name":"Changed guardian","phone":"01012345678","address":"Synthetic address"}`
	wantStatus(t, f.request(g, "PUT", "/api/v1/guardian/profile", "closed-profile", profile), 423)
	registration := `{"name":"New guardian","username":"new.guardian","password":"OriginalPassword123!","phone":"01012345678","identity":"12345678901234","address":"Synthetic address","policyIds":[]}`
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "closed-public-registration", registration), 423)
	var name string
	var count int
	if err := f.db.QueryRow(`SELECT name FROM users WHERE id='guardian'`).Scan(&name); err != nil || name != "guardian" {
		t.Fatalf("closed profile changed %q %v", name, err)
	}
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM users WHERE username='new.guardian'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("closed registration created account %d %v", count, err)
	}
	if _, err := f.svc.e.SetApplicationClosed(t.Context(), a, "open-guardians", "guardians", 1, false); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(g, "PUT", "/api/v1/guardian/profile", "closed-profile", profile), 200)
}
