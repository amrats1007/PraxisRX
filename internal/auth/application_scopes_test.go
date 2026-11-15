package auth

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/operations"
)

func scopedRequest(f *authFixture, c authClient, method, path, scope, key, body string) *httptest.ResponseRecorder {
	f.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	if scope != "" {
		r.Header.Set("X-PraxisRX-Application", scope)
	}
	if c.cookie != nil {
		r.AddCookie(c.cookie)
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	out := httptest.NewRecorder()
	f.mux.ServeHTTP(out, r)
	return out
}

func scopedWorker(t *testing.T, f *authFixture) (authClient, authClient) {
	t.Helper()
	owner := f.actor("owner", "staff", []string{"*"})
	worker := f.actor("worker", "staff", []string{"patients.read"})
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('worker','doctor')"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "scoped-role", `{"version":0,"levels":{"patients":3},"applicationScopes":{"doctor/clinical":{"patients":3},"doctor/patient-file":{"patients":0},"doctor/patients":{"patients":1},"reception/patients":{"patients":0}}}`), 200)
	return owner, worker
}

func TestDirectoryVisitHistoryUsesIndependentPatientApplicationScope(t *testing.T) {
	f := fixture(t)
	_, worker := scopedWorker(t, f)
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	if _, err := f.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('directory-scope-child','Child','2030-01-01T08:00:00Z');
 INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at)
 VALUES('directory-scope-booking','directory-scope-child','2030-01-28T08:00:00Z','2030-01-28T08:20:00Z','consult','normal','staff',10000,'scheduled','owner','2030-01-01T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/staff/patient-visit-history?context=directory&patientId=directory-scope-child&limit=100"
	for _, scope := range []string{"patients", "reception/patients", ""} {
		wantStatus(t, scopedRequest(f, worker, "GET", path, scope, "", ""), 403)
	}
	response := scopedRequest(f, worker, "GET", path, "doctor/patients", "", "")
	wantStatus(t, response, 200)
	result := data(t, response)
	if result["counts"].(map[string]any)["all"] != float64(1) {
		t.Fatal(result)
	}
	item := result["items"].([]any)[0].(map[string]any)
	if item["kind"] != "appointment" || item["priceMinor"] != nil || item["chiefComplaint"] != nil {
		t.Fatal(item)
	}
}

func TestSystemRoleScopeSavePreservesIndependentMatrices(t *testing.T) {
	f := fixture(t)
	owner, worker := scopedWorker(t, f)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "change-one-scope", `{"version":1,"levels":{"patients":3},"applicationScopes":{"doctor/patients":{"patients":2}}}`), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "legacy-save", `{"version":2,"levels":{"patients":5}}`), 200)
	me := f.request(worker, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, me, 200)
	a := data(t, me)["actor"].(map[string]any)
	if a["applicationScopesConfigured"] != true {
		t.Fatalf("scope configuration missing: %v", a)
	}
	if got := data(t, me)["applicationAccess"].(map[string]any)["levels"].(map[string]any)["patients"]; got != float64(3) {
		t.Fatalf("account preview borrowed old flat permission: %v", got)
	}
	scopes := a["applicationScopes"].(map[string]any)
	for scope, want := range map[string]float64{"doctor/clinical": 3, "doctor/patient-file": 0, "doctor/patients": 2, "reception/patients": 0} {
		if got := scopes[scope].(map[string]any)["patients"]; got != want {
			t.Fatalf("%s patients=%v, want %v", scope, got, want)
		}
	}
	var version, explicitZero int
	if err := f.db.QueryRow("SELECT version FROM system_roles WHERE id='doctor'").Scan(&version); err != nil || version != 3 {
		t.Fatal("scope saves did not share the role version", version, err)
	}
	if err := f.db.QueryRow("SELECT level FROM system_role_scope_grants WHERE role_id='doctor' AND scope_id='doctor/patient-file' AND application_id='patients'").Scan(&explicitZero); err != nil || explicitZero != 0 {
		t.Fatal("explicit deny was not persisted", explicitZero, err)
	}
}

func TestSystemRoleScopeValidationIsAtomic(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	for i, scopes := range []string{`{"doctor/unknown":{"patients":1}}`, `{"doctor/chat":{"appointments":1}}`, `{"doctor/patients":{"unknown":1}}`, `{"doctor/patients":{"patients":6}}`, `{"doctor/patients":null}`} {
		out := f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", core.JSON(i), `{"version":0,"levels":{"patients":1},"applicationScopes":`+scopes+`}`)
		wantStatus(t, out, 400)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "guardian-scopes", `{"version":0,"levels":{},"applicationScopes":{"doctor/patients":{"patients":1}}}`), 400)
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM system_roles").Scan(&count); err != nil || count != 0 {
		t.Fatal("invalid scope saved role", count, err)
	}
}

func TestScopeDelegationCannotBorrowSiblingAuthority(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	editor := f.actor("editor", "staff", []string{"users.manage"})
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('editor','assistant')"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "empty-target", `{"version":0,"levels":{}}`), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "editor-scopes", `{"version":0,"levels":{"roles":3,"team":3,"patients":3},"applicationScopes":{"doctor/clinical":{"patients":0},"doctor/patient-file":{"patients":3}}}`), 200)
	out := f.request(editor, "PUT", "/api/v1/staff/system-roles/doctor", "borrow-sibling", `{"version":1,"levels":{},"applicationScopes":{"doctor/clinical":{"patients":2}}}`)
	wantStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "delegation_forbidden") {
		t.Fatal("scope delegation returned wrong denial", out.Body.String())
	}
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/system-roles/doctor", "delegate-own-scope", `{"version":1,"levels":{"patients":5},"applicationScopes":{"doctor/patient-file":{"patients":2}}}`), 200)
	// The same restriction must apply when assigning a role, not only editing it.
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "owner-grants-denied-scope", `{"version":2,"levels":{"patients":5},"applicationScopes":{"doctor/clinical":{"patients":2}}}`), 200)
	wantStatus(t, f.request(editor, "POST", "/api/v1/staff/users", "assign-superior-scope", `{"portal":"staff","workspaceRole":"doctor","username":"next","name":"Next","password":"OriginalPassword123!"}`), 403)
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM users WHERE username='next'").Scan(&count); err != nil || count != 0 {
		t.Fatal("scope-restricted editor created superior account", count, err)
	}
}

func TestLegacyRoleOperationalRequestsKeepNoHeaderCompatibility(t *testing.T) {
	f := fixture(t)
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	owner := f.actor("owner", "staff", []string{"*"})
	worker := f.actor("worker", "staff", []string{"patients.read"})
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('worker','doctor'); INSERT INTO patients(id,name,created_at) VALUES('child','Legacy child','now')"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "legacy-role", `{"version":0,"levels":{"patients":1}}`), 200)
	wantStatus(t, f.request(worker, "GET", "/api/v1/staff/patients/child", "", ""), 200)
	wantStatus(t, scopedRequest(f, worker, "GET", "/api/v1/staff/patients/child", "doctor/patients", "", ""), 200)
}

func TestOperationalMetadataMutationsRequireScope(t *testing.T) {
	f := fixture(t)
	owner, worker := scopedWorker(t, f)
	f.mux.Handle("POST /api/v1/staff/data-access", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			core.DataResource
			Version int64 `json:"version"`
			Closed  bool  `json:"closed"`
		}
		if err := core.Decode(r, &input); err != nil {
			core.Fail(w, r, err)
			return
		}
		state, err := f.svc.e.SetDataLock(r.Context(), core.ActorFrom(r.Context()), core.Key(r), input.DataResource, input.Version, input.Closed)
		core.Handle(w, r, state, err)
	}))
	if _, err := f.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('child','Child','now')"); err != nil {
		t.Fatal(err)
	}
	body := `{"applicationId":"patients","resourceType":"patient","resourceId":"child","version":0,"closed":true}`
	wantStatus(t, f.request(worker, "POST", "/api/v1/staff/data-access", "missing-lock-scope", body), 403)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/data-access", "doctor/patient-file", "denied-lock-scope", body), 403)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/data-access", "doctor/clinical", "selected-lock-scope", body), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "open-scope-level", `{"version":1,"levels":{"patients":3,"roles":3},"applicationScopes":{"doctor/clinical":{"patients":4}}}`), 200)
	if _, err := f.db.Exec("INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('patients',1,1,'owner','now')"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(worker, "POST", "/api/v1/staff/application-access/patients/open", "missing-open-scope", `{"version":1}`), 403)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/application-access/patients/open", "doctor/patient-file", "denied-open-scope", `{"version":1}`), 403)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/application-access/patients/open", "doctor/clinical", "selected-open-scope", `{"version":1}`), 200)
	adminLock := `{"applicationId":"roles","resourceType":"system-role","resourceId":"doctor","version":0,"closed":true}`
	wantStatus(t, f.request(worker, "POST", "/api/v1/staff/data-access", "global-role-lock", adminLock), 200)
}

func TestScopedRoleKeepsGlobalGuardianCredentialAdministration(t *testing.T) {
	f := fixture(t)
	owner, worker := scopedWorker(t, f)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "guardian-management", `{"version":1,"levels":{"patients":3,"guardians":3},"applicationScopes":{"doctor/patient-file":{"guardians":3}}}`), 200)
	out := f.request(worker, "POST", "/api/v1/staff/guardians/parent/temporary-password", "guardian-credential", `{}`)
	wantStatus(t, out, 400)
	if !strings.Contains(out.Body.String(), "credential_reason_required") {
		t.Fatal("global credential route did not reach its normal input validation", out.Body.String())
	}
}

func TestDashboardScopeKeepsGlobalNotificationActions(t *testing.T) {
	f := fixture(t)
	_, worker := scopedWorker(t, f)
	f.mux.Handle("POST /api/v1/staff/notifications/read-all", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/notifications/read-all", "doctor/dashboard", "mark-notifications", `{}`), 200)
}

func TestScopedGuardianContactsCannotAdministerGuardianAccounts(t *testing.T) {
	f := fixture(t)
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	owner, worker := scopedWorker(t, f)
	f.actor("parent", "guardian", []string{})
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "guardian-contacts-only", `{"version":1,"levels":{"patients":3,"roles":3,"team":3,"guardians":0},"applicationScopes":{"doctor/patient-file":{"guardians":3}}}`), 200)
	wantStatus(t, scopedRequest(f, worker, "GET", "/api/v1/staff/bindings", "doctor/patient-file", "", ""), 200)
	wantStatus(t, scopedRequest(f, worker, "GET", "/api/v1/staff/bindings", "administration/guardians", "", ""), 403)
	for _, scope := range []string{"", "doctor/patient-file", "administration/guardians"} {
		out := scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/parent/temporary-password", scope, "guardian-contact-reset-"+scope, `{"reason":"Synthetic permission check"}`)
		if out.Code != 403 {
			t.Fatalf("guardian contact scope %q gained credential administration: status %d", scope, out.Code)
		}
		out = scopedRequest(f, worker, "POST", "/api/v1/staff/users/parent/access", scope, "guardian-contact-edit-"+scope, `{"accessVersion":0,"name":"Escalated"}`)
		wantStatus(t, out, 403)
	}
	var restricted int
	var name string
	if err := f.db.QueryRow("SELECT name,must_change FROM users WHERE id='parent'").Scan(&name, &restricted); err != nil || name != "parent" || restricted != 0 {
		t.Fatal("guardian contact permission changed an account", name, restricted, err)
	}
	// Contact authority must also fail to delegate a role with global guardian
	// administration even when every operational matrix in that role is zero.
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "empty-guardian-admin-role", `{"version":0,"levels":{}}`), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "global-guardian-admin-role", `{"version":1,"levels":{"guardians":3},"applicationScopes":{}}`), 200)
	out := f.request(worker, "POST", "/api/v1/staff/users", "delegate-guardian-admin", `{"portal":"staff","workspaceRole":"assistant","username":"guardian-manager","name":"Guardian manager","password":"OriginalPassword123!"}`)
	wantStatus(t, out, 403)
}

func TestIndependentScopeRealReadsWritesAndReplay(t *testing.T) {
	f := fixture(t)
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	_, worker := scopedWorker(t, f)
	if _, err := f.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('child','Scope secret child','now')"); err != nil {
		t.Fatal(err)
	}
	for _, scope := range []string{"doctor/clinical", "doctor/patients"} {
		out := scopedRequest(f, worker, "GET", "/api/v1/staff/patients/child", scope, "", "")
		wantStatus(t, out, 200)
		if !strings.Contains(out.Body.String(), "Scope secret child") {
			t.Fatal("allowed scoped read did not return the patient")
		}
	}
	for _, scope := range []string{"", "doctor/patient-file", "reception/patients", "doctor/unknown", "administration/patients"} {
		out := scopedRequest(f, worker, "GET", "/api/v1/staff/patients/child", scope, "", "")
		if out.Code != 400 && out.Code != 403 {
			t.Fatalf("scope %q admitted secret patient: %d %s", scope, out.Code, out.Body)
		}
		if strings.Contains(out.Body.String(), "Scope secret child") {
			t.Fatal("denied scope leaked patient")
		}
	}
	body := `{"name":"Scoped new child","dob":"2020-01-01","gender":"female","phone":"01012345678"}`
	first := scopedRequest(f, worker, "POST", "/api/v1/staff/patients", "doctor/clinical", "patient-key", body)
	wantStatus(t, first, 200)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/patients", "doctor/clinical", "patient-key", body), 200)
	for _, scope := range []string{"doctor/patients", "doctor/patient-file", "reception/patients", "doctor/dashboard", ""} {
		out := scopedRequest(f, worker, "POST", "/api/v1/staff/patients", scope, "patient-key", body)
		wantStatus(t, out, 403)
		if strings.Contains(out.Body.String(), "Scoped new child") {
			t.Fatal("sibling scope obtained cached patient mutation")
		}
	}
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM patients WHERE name='Scoped new child'").Scan(&count); err != nil || count != 1 {
		t.Fatal("scoped writes mutated unexpected patient count", count, err)
	}
	wantStatus(t, f.request(worker, "GET", "/api/v1/staff/auth/me", "", ""), 200)
	wantStatus(t, f.request(worker, "GET", "/api/v1/staff/application-access", "", ""), 200)
}

func TestCommandRejectsScopeRevocationBeforeMutationOrCachedReplay(t *testing.T) {
	for _, replay := range []bool{false, true} {
		t.Run(map[bool]string{false: "mutation", true: "replay"}[replay], func(t *testing.T) {
			f := fixture(t)
			_, worker := scopedWorker(t, f)
			var pause atomic.Bool
			paused, resume := make(chan struct{}), make(chan struct{})
			var mutations atomic.Int32
			f.mux.Handle("POST /api/v1/staff/patients/scope-race", f.svc.Middleware("patients.register", func(w http.ResponseWriter, r *http.Request) {
				if pause.Load() {
					close(paused)
					<-resume
				}
				a := core.ActorFrom(r.Context())
				result, err := f.svc.e.Command(r.Context(), a, core.Key(r), "patient.create", "patients", map[string]string{"same": "input"}, func(*sql.Tx) (any, error) {
					mutations.Add(1)
					return "cached scoped payload", nil
				})
				core.Handle(w, r, result, err)
			}))
			if replay {
				wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/patients/scope-race", "doctor/clinical", "scope-key", `{}`), 200)
			}
			pause.Store(true)
			response := make(chan *httptest.ResponseRecorder, 1)
			go func() {
				response <- scopedRequest(f, worker, "POST", "/api/v1/staff/patients/scope-race", "doctor/clinical", "scope-key", `{}`)
			}()
			<-paused
			if _, err := f.db.Exec("UPDATE system_role_scope_grants SET level=1 WHERE role_id='doctor' AND scope_id='doctor/clinical' AND application_id='patients'"); err != nil {
				t.Fatal(err)
			}
			close(resume)
			out := <-response
			wantStatus(t, out, 403)
			if !strings.Contains(out.Body.String(), "permissions_changed") || strings.Contains(out.Body.String(), "cached scoped payload") {
				t.Fatal("scope revocation failed transaction validation", out.Body.String())
			}
			want := int32(0)
			if replay {
				want = 1
			}
			if mutations.Load() != want {
				t.Fatal("revoked scope mutated state")
			}
		})
	}
}
