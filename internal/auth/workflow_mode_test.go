package auth

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// workflowFixture creates one signed-in account for each workspace: doctor,
// reception and administrator roles, and "clinic", whose custom role opens only
// the combined clinic workspace.
func workflowFixture(t *testing.T) (*authFixture, map[string]authClient) {
	t.Helper()
	f := fixture(t)
	clients := map[string]authClient{}
	for _, role := range []string{"doctor", "assistant", "admin"} {
		clients[role] = f.actor(role, "staff", []string{"*"})
		if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES(?,?)", role, role); err != nil {
			t.Fatal(err)
		}
	}
	clients["clinic"] = f.actor("clinic", "staff", []string{})
	statements := []string{
		`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('clinic','doctor')`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version,deleted) VALUES('clinic-role','doctor','العيادة','Clinic',1,0)`,
		`INSERT INTO system_role_memberships(user_id,role_id) VALUES('clinic','clinic-role')`,
	}
	for _, id := range []string{"patients", "visits", "clinical"} {
		statements = append(statements, `INSERT INTO custom_system_role_grants(role_id,application_id,level) VALUES('clinic-role','`+id+`',3)`)
	}
	for _, scope := range core.ApplicationScopeCatalog() {
		level := "0"
		if scope.ID == "clinic/clinical" {
			level = "3"
		}
		for _, id := range scope.Permissions {
			statements = append(statements, `INSERT INTO custom_system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('clinic-role','`+scope.ID+`','`+id+`',`+level+`)`)
		}
	}
	for _, q := range statements {
		if _, err := f.db.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	return f, clients
}

func setWorkflow(t *testing.T, f *authFixture, mode string) {
	t.Helper()
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('workflow',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, core.JSON(core.WorkflowSetting{Mode: mode}), core.Now()); err != nil {
		t.Fatal(err)
	}
}

func signIn(f *authFixture, username string) (int, string) {
	out := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"`+username+`","password":"OriginalPassword123!"}`)
	return out.Code, out.Body.String()
}

func TestSeparateWorkflowRejectsClinicWorkspaceOnlyAccounts(t *testing.T) {
	f, _ := workflowFixture(t)
	for user, want := range map[string]int{"doctor": 200, "assistant": 200, "admin": 200, "clinic": 403} {
		if got, body := signIn(f, user); got != want {
			t.Errorf("%s: %d want %d %s", user, got, want, body)
		}
	}
}

func TestCombinedWorkflowSignsInOnlyClinicWorkspaceAndAdmin(t *testing.T) {
	f, _ := workflowFixture(t)
	setWorkflow(t, f, core.WorkflowCombined)
	for user, want := range map[string]int{"doctor": 403, "assistant": 403, "admin": 200, "clinic": 200} {
		got, body := signIn(f, user)
		if got != want {
			t.Errorf("%s: %d want %d %s", user, got, want, body)
		}
		if want == 403 && !strings.Contains(body, "workflow_role_disabled") {
			t.Errorf("%s: %s", user, body)
		}
	}
}

func TestOpenSessionIsRejectedOutsideItsWorkflow(t *testing.T) {
	f, clients := workflowFixture(t)
	setWorkflow(t, f, core.WorkflowCombined)
	out := f.request(clients["doctor"], "GET", "/api/v1/staff/auth/me", "", "")
	if out.Code != 401 || !strings.Contains(out.Body.String(), "workflow_role_disabled") {
		t.Fatalf("%d %s", out.Code, out.Body.String())
	}
	wantStatus(t, f.request(clients["clinic"], "GET", "/api/v1/staff/auth/me", "", ""), 200)
}

func TestSessionCarriesWorkflowMode(t *testing.T) {
	f, clients := workflowFixture(t)
	setWorkflow(t, f, core.WorkflowCombined)
	out := f.request(clients["clinic"], "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, out, 200)
	if actor := data(t, out)["actor"].(map[string]any); actor["workflowMode"] != core.WorkflowCombined {
		t.Fatalf("actor %v", actor)
	}
}

func TestSetupStoresWorkflowMode(t *testing.T) {
	f := productionSetupFixture(t)
	body := deferredSetupBody(deferredSetupClinic, deferredSetupHours, `,"workflowMode":"combined"`)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "workflow-setup", body), 200)
	if mode, err := core.ReadWorkflowMode(t.Context(), f.db); err != nil || mode != core.WorkflowCombined {
		t.Fatalf("%q %v", mode, err)
	}
}

func TestSetupRejectsUnknownWorkflowMode(t *testing.T) {
	f := productionSetupFixture(t)
	body := deferredSetupBody(deferredSetupClinic, deferredSetupHours, `,"workflowMode":"solo"`)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "workflow-setup", body), 400)
}

func TestSetupDefaultsToSeparateWorkflow(t *testing.T) {
	f := productionSetupFixture(t)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "workflow-setup", deferredSetupBody(deferredSetupClinic, deferredSetupHours, "")), 200)
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='workflow'`).Scan(&raw); err != nil || !strings.Contains(raw, `"separate"`) {
		t.Fatalf("%q %v", raw, err)
	}
}

func TestAdministratorSwitchesWorkflowAndBlockedSessionsEnd(t *testing.T) {
	f, clients := workflowFixture(t)
	out := f.request(clients["admin"], "PUT", "/api/v1/staff/workflow-mode", "combined", `{"mode":"combined"}`)
	wantStatus(t, out, 200)
	if got := data(t, out)["disabledAccounts"]; got != float64(2) {
		t.Fatalf("disabled %v", got)
	}
	var sessions int
	f.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE user_id IN ('doctor','assistant')`).Scan(&sessions)
	if sessions != 0 {
		t.Fatalf("%d blocked sessions remain", sessions)
	}
	wantStatus(t, f.request(clients["clinic"], "GET", "/api/v1/staff/auth/me", "", ""), 200)
	wantStatus(t, f.request(clients["admin"], "GET", "/api/v1/staff/auth/me", "", ""), 200)

	out = f.request(clients["admin"], "PUT", "/api/v1/staff/workflow-mode", "separate", `{"mode":"separate"}`)
	wantStatus(t, out, 200)
	if got := data(t, out)["disabledAccounts"]; got != float64(1) {
		t.Fatalf("disabled after returning to separate workspaces: %v", got)
	}
	wantStatus(t, f.request(clients["clinic"], "GET", "/api/v1/staff/auth/me", "", ""), 401)
	wantStatus(t, f.request(clients["doctor"], "GET", "/api/v1/staff/auth/me", "", ""), 401)
	for _, user := range []string{"doctor", "assistant"} {
		if status, body := signIn(f, user); status != 200 {
			t.Errorf("%s could not sign in after returning to separate workspaces: %d %s", user, status, body)
		}
	}
}

func TestWorkflowSwitchRefusesToLockOutItsAuthor(t *testing.T) {
	f, clients := workflowFixture(t)
	out := f.request(clients["doctor"], "PUT", "/api/v1/staff/workflow-mode", "combined", `{"mode":"combined"}`)
	wantStatus(t, out, 409)
	if !strings.Contains(out.Body.String(), "workflow_mode_self_lockout") {
		t.Fatal(out.Body.String())
	}
	if mode, _ := core.ReadWorkflowMode(t.Context(), f.db); mode != core.WorkflowSeparate {
		t.Fatal(mode)
	}
}

func TestWorkflowModeRejectsUnknownMode(t *testing.T) {
	f, clients := workflowFixture(t)
	wantStatus(t, f.request(clients["admin"], "PUT", "/api/v1/staff/workflow-mode", "bad", `{"mode":"solo"}`), 400)
}

func TestWorkflowModeRequiresSettingsAuthority(t *testing.T) {
	f, _ := workflowFixture(t)
	reader := f.actor("reader", "staff", []string{"patients.read"})
	wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/workflow-mode", "denied", `{"mode":"combined"}`), 403)
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/workflow-mode", "", ""), 403)
}

func TestWorkflowModeStateCountsAccounts(t *testing.T) {
	f, clients := workflowFixture(t)
	out := f.request(clients["admin"], "GET", "/api/v1/staff/workflow-mode", "", "")
	wantStatus(t, out, 200)
	state := data(t, out)
	accounts := state["accounts"].(map[string]any)
	// doctor and reception sign in separately; only "clinic" in the combined mode.
	if state["mode"] != "separate" || accounts["administrators"] != float64(1) || accounts["staff"] != float64(3) || accounts["separate"] != float64(2) || accounts["combined"] != float64(1) {
		t.Fatalf("%v", state)
	}
}

func TestAccountListMarksAccountsOutsideTheWorkflow(t *testing.T) {
	f, clients := workflowFixture(t)
	setWorkflow(t, f, core.WorkflowCombined)
	out := f.request(clients["admin"], "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, out, 200)
	var body struct {
		Data []map[string]any `json:"data"`
	}
	if err := json.Unmarshal(out.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{"doctor": false, "assistant": false, "clinic": true, "admin": true}
	for _, row := range body.Data {
		if expected, ok := want[row["id"].(string)]; ok && row["workflowAvailable"] != expected {
			t.Errorf("%s: workflowAvailable=%v want %v", row["id"], row["workflowAvailable"], expected)
		}
	}
}
