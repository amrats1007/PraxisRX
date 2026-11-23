package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

type authFixture struct {
	t   *testing.T
	db  *sql.DB
	svc *Service
	mux *http.ServeMux
}
type authClient struct {
	cookie *http.Cookie
	csrf   string
}

func fixture(t *testing.T) *authFixture {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	svc := New(core.New(db), Options{Development: true, BackupDirectory: "C:/clinic-backups"})
	m := http.NewServeMux()
	svc.Register(m)
	return &authFixture{t, db, svc, m}
}
func (f *authFixture) actor(id, portal string, permissions []string) authClient {
	f.t.Helper()
	hash, err := HashPassword("OriginalPassword123!")
	if err != nil {
		f.t.Fatal(err)
	}
	_, err = f.db.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES(?,?,?,?,?,?,?)", id, portal, id, id, hash, core.JSON(permissions), core.Now())
	if err != nil {
		f.t.Fatal(err)
	}
	out := httptest.NewRecorder()
	csrf, err := f.svc.session(out, core.Actor{ID: id, Portal: portal, Permissions: permissions})
	if err != nil {
		f.t.Fatal(err)
	}
	return authClient{out.Result().Cookies()[0], csrf}
}
func (f *authFixture) request(c authClient, method, path, key, body string) *httptest.ResponseRecorder {
	f.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	out := httptest.NewRecorder()
	f.mux.ServeHTTP(out, r)
	return out
}
func wantStatus(t *testing.T, r *httptest.ResponseRecorder, status int) {
	t.Helper()
	if r.Code != status {
		t.Fatalf("want %d, got %d: %s", status, r.Code, r.Body.String())
	}
}
func data(t *testing.T, r *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var v struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v.Data
}
func responseClient(t *testing.T, r *httptest.ResponseRecorder) authClient {
	t.Helper()
	v := data(t, r)
	return authClient{r.Result().Cookies()[0], v["csrf"].(string)}
}

func TestDelegationCannotDisableSuperior(t *testing.T) {
	f := fixture(t)
	f.actor("doctor", "staff", []string{"*"})
	delegate := f.actor("delegate", "staff", []string{"users.manage", "users.delete"})
	f.actor("subordinate", "staff", []string{})
	wantStatus(t, f.request(delegate, "POST", "/api/v1/staff/users/doctor/access", "deny", `{"permissions":[],"active":false}`), 403)
	wantStatus(t, f.request(delegate, "POST", "/api/v1/staff/users/subordinate/access", "allow", `{"permissions":[],"active":false}`), 200)
	var active int
	if err := f.db.QueryRow("SELECT active FROM users WHERE id='doctor'").Scan(&active); err != nil || active != 1 {
		t.Fatalf("doctor was disabled: %v %d", err, active)
	}
}
func TestCreateUserIdempotency(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	body := `{"portal":"staff","username":"nurse","name":"Nurse","password":"NewPassword12345!","permissions":["visits.intake"]}`
	first := f.request(admin, "POST", "/api/v1/staff/users", "new", body)
	wantStatus(t, first, 200)
	again := f.request(admin, "POST", "/api/v1/staff/users", "new", body)
	wantStatus(t, again, 200)
	if first.Body.String() != again.Body.String() {
		t.Fatalf("replay changed result: %s / %s", first.Body, again.Body)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "new", strings.Replace(body, "Nurse", "Other", 1)), 409)
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM users WHERE username='nurse'").Scan(&n)
	if n != 1 {
		t.Fatalf("created %d users", n)
	}
	f.db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='user.create'").Scan(&n)
	if n != 1 {
		t.Fatalf("created %d audit entries", n)
	}
}
func TestPasswordChangeRejectsDifferentPasswordForSameKey(t *testing.T) {
	f := fixture(t)
	c := f.actor("admin", "staff", []string{"*"})
	first := f.request(c, "POST", "/api/v1/staff/auth/change-password", "change", `{"currentPassword":"OriginalPassword123!","password":"SecondPassword123!"}`)
	wantStatus(t, first, 200)
	c = responseClient(t, first)
	wantStatus(t, f.request(c, "POST", "/api/v1/staff/auth/change-password", "change", `{"currentPassword":"SecondPassword123!","password":"ThirdPassword123!"}`), 409)
	var hash string
	f.db.QueryRow("SELECT password_hash FROM users WHERE id='admin'").Scan(&hash)
	if !VerifyPassword(hash, "SecondPassword123!") {
		t.Fatal("password unexpectedly changed")
	}
}
func TestGuardianAcknowledgesCurrentPolicies(t *testing.T) {
	f := fixture(t)
	for _, p := range []struct {
		id, kind string
		version  int
	}{{"terms-old", "terms", 1}, {"terms-current", "terms", 2}, {"privacy", "privacy", 1}, {"refund", "refund", 1}} {
		_, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,'en','Title','Content',?,1,?)", p.id, p.kind, p.version, core.Now())
		if err != nil {
			t.Fatal(err)
		}
	}
	body := `{"username":"parent","password":"ParentPassword123!","name":"Parent","phone":"01000000000","identity":"ID-1","address":"Cairo","policyIds":["terms-old","privacy","refund"]}`
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "old", body), 400)
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM users").Scan(&n)
	if n != 0 {
		t.Fatal("stale consent created account")
	}
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "duplicates", strings.Replace(body, `"terms-old"`, `"terms-current","terms-current"`, 1)), 400)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "current", strings.Replace(body, "terms-old", "terms-current", 1)), 200)
}
func TestMalformedSettingsDoNotOverwrite(t *testing.T) {
	for _, tc := range []struct{ key, good, bad string }{{"security", `{"sessionMinutes":30}`, `{"sessionMinutes":"no"}`}, {"vitals", `{"fields":[{"key":"chiefComplaint","required":true}]}`, `{"fields":[{"key":"weight","unit":"kg","required":false}]}`}} {
		t.Run(tc.key, func(t *testing.T) {
			f := fixture(t)
			admin := f.actor("admin", "staff", []string{"*"})
			_, err := f.db.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES(?,?,1,?)", tc.key, tc.good, core.Now())
			if err != nil {
				t.Fatal(err)
			}
			wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/"+tc.key, "invalid", `{"version":1,"value":`+tc.bad+`}`), 400)
			var raw string
			var version int
			f.db.QueryRow("SELECT value,version FROM settings WHERE key=?", tc.key).Scan(&raw, &version)
			if raw != tc.good || version != 1 {
				t.Fatalf("invalid setting persisted: %s version %d", raw, version)
			}
		})
	}
}
func TestStaffPermissionAlternatives(t *testing.T) {
	f := fixture(t)
	f.mux.Handle("POST /api/v1/staff/capture", f.svc.Middleware("clinical.write|results.capture", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	capture := f.actor("capture", "staff", []string{"results.capture"})
	wantStatus(t, f.request(capture, "POST", "/api/v1/staff/capture", "capture", `{}`), 200)
	denied := f.actor("denied", "staff", []string{"patients.read"})
	wantStatus(t, f.request(denied, "POST", "/api/v1/staff/capture", "denied", `{}`), 403)
}
func TestGuardianAccountCredentialLifecycle(t *testing.T) {
	f := fixture(t)
	secretary := f.actor("secretary", "staff", []string{"guardians.manage", "guardians.create"})
	body := `{"name":"Parent","phone":"01000000000","identity":"ID-1","address":"Cairo"}`
	first := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "create-parent", body)
	wantStatus(t, first, 200)
	v := data(t, first)
	user := v["user"].(map[string]any)
	id := user["id"].(string)
	username := user["username"].(string)
	password := v["temporaryPassword"].(string)
	replay := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "create-parent", body)
	wantStatus(t, replay, 409)
	if !strings.Contains(replay.Body.String(), "temporary_credential_reissue_required") {
		t.Fatal(replay.Body.String())
	}
	var raw string
	f.db.QueryRow("SELECT response FROM commands WHERE command_key='create-parent'").Scan(&raw)
	if strings.Contains(raw, password) {
		t.Fatal("temporary password persisted in command cache")
	}
	login := f.request(authClient{}, "POST", "/api/v1/guardian/auth/login", "", core.JSON(map[string]string{"username": username, "password": password}))
	wantStatus(t, login, 200)
	guardian := responseClient(t, login)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/login", "", core.JSON(map[string]string{"username": username, "password": password})), 401)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/profile", "", ""), 403)
	reset := f.request(secretary, "POST", "/api/v1/staff/guardians/"+id+"/temporary-password", "reissue", `{"reason":"Guardian lost the initial credential"}`)
	wantStatus(t, reset, 200)
	newPassword := data(t, reset)["temporaryPassword"].(string)
	if newPassword == password {
		t.Fatal("reset reused secret")
	}
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/auth/me", "", ""), 401)
	wantStatus(t, f.request(secretary, "POST", "/api/v1/staff/guardians/"+id+"/temporary-password", "reissue", `{"reason":"Guardian lost the initial credential"}`), 409)
	login = f.request(authClient{}, "POST", "/api/v1/guardian/auth/login", "", core.JSON(map[string]string{"username": username, "password": newPassword}))
	wantStatus(t, login, 200)
	guardian = responseClient(t, login)
	changed := f.request(guardian, "POST", "/api/v1/guardian/auth/change-password", "set-password", `{"password":"GuardianPermanent123!"}`)
	wantStatus(t, changed, 200)
	guardian = responseClient(t, changed)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/profile", "", ""), 200)
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM credential_deliveries WHERE user_id=? AND reason='Guardian lost the initial credential'", id).Scan(&n)
	if n != 1 {
		t.Fatalf("missing reasoned credential audit: %d", n)
	}
	// Unused reissued passwords expire after 24 hours.
	reset = f.request(secretary, "POST", "/api/v1/staff/guardians/"+id+"/temporary-password", "expire", `{"reason":"New printed credential"}`)
	wantStatus(t, reset, 200)
	password = data(t, reset)["temporaryPassword"].(string)
	now := f.svc.e.Now()
	f.svc.e.Now = func() time.Time { return now.Add(25 * time.Hour) }
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/login", "", core.JSON(map[string]string{"username": username, "password": password})), 401)
}
func TestCredentialResetRequiresTargetDominance(t *testing.T) {
	f := fixture(t)
	f.actor("doctor", "staff", []string{"*"})
	delegate := f.actor("delegate", "staff", []string{"users.manage"})
	secretary := f.actor("secretary", "staff", []string{"guardians.manage"})
	wantStatus(t, f.request(delegate, "POST", "/api/v1/staff/users/doctor/temporary-password", "reset", `{"reason":"Attempt"}`), 403)
	wantStatus(t, f.request(secretary, "POST", "/api/v1/staff/guardians/doctor/temporary-password", "reset", `{"reason":"Attempt"}`), 403)
}
func TestBackupDirectoryCannotBeChangedThroughSettings(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/backup", "backup", `{"version":0,"value":{"intervalMinutes":15,"directory":"C:/elsewhere","r2Enabled":false}}`), 400)
}

func TestLoginCannotIssueSessionAfterCredentialWasReplaced(t *testing.T) {
	f := fixture(t)
	f.actor("admin", "staff", []string{"*"})
	replacement, err := HashPassword("ReplacementPassword123!")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	calls := 0
	f.svc.e.Now = func() time.Time {
		calls++
		if calls == 2 {
			if _, err := f.db.Exec("UPDATE users SET password_hash=? WHERE id='admin'", replacement); err != nil {
				t.Fatal(err)
			}
		}
		return now
	}
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"admin","password":"OriginalPassword123!"}`), 401)
}

func TestConcurrentPasswordChangesDoNotOverwriteEachOther(t *testing.T) {
	f := fixture(t)
	client := f.actor("admin", "staff", []string{"*"})
	ready := make(chan struct{}, 2)
	release := make(chan struct{})
	f.svc.opt.SecretFingerprint = func(value string) string { ready <- struct{}{}; <-release; return value }
	responses := make(chan *httptest.ResponseRecorder, 2)
	var wg sync.WaitGroup
	for _, password := range []string{"ConcurrentPasswordA123!", "ConcurrentPasswordB123!"} {
		wg.Add(1)
		go func(p string) {
			defer wg.Done()
			responses <- f.request(client, "POST", "/api/v1/staff/auth/change-password", p, core.JSON(map[string]string{"currentPassword": "OriginalPassword123!", "password": p}))
		}(password)
	}
	<-ready
	<-ready
	close(release)
	wg.Wait()
	close(responses)
	statuses := map[int]int{}
	for response := range responses {
		statuses[response.Code]++
	}
	if statuses[200] != 1 || statuses[409] != 1 {
		t.Fatalf("concurrent changes should have one winner: %v", statuses)
	}
}

func TestRevokedRestrictedSessionCannotReplaceReissuedCredential(t *testing.T) {
	f := fixture(t)
	c := f.actor("parent", "guardian", []string{})
	if _, err := f.db.Exec("UPDATE users SET must_change=1 WHERE id='parent'"); err != nil {
		t.Fatal(err)
	}
	replacement, err := HashPassword("ReissuedTemporary123!")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	revoked := false
	// Reissue after authenticate read the old session, before changePassword reads the hash.
	f.svc.e.Now = func() time.Time {
		if !revoked {
			revoked = true
			if _, err := f.db.Exec("UPDATE users SET password_hash=? WHERE id='parent'", replacement); err != nil {
				t.Fatal(err)
			}
			if _, err := f.db.Exec("DELETE FROM sessions WHERE user_id='parent'"); err != nil {
				t.Fatal(err)
			}
		}
		return now
	}
	wantStatus(t, f.request(c, "POST", "/api/v1/guardian/auth/change-password", "old-session", `{"password":"UnauthorizedNew123!"}`), 409)
	var hash string
	f.db.QueryRow("SELECT password_hash FROM users WHERE id='parent'").Scan(&hash)
	if !VerifyPassword(hash, "ReissuedTemporary123!") {
		t.Fatal("revoked session overwrote reissued credential")
	}
}

func TestSetupCreatesFinitePermissionCatalog(t *testing.T) {
	f := fixture(t)
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup", `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":{"nameAr":"Clinic","nameEn":"Clinic","specialtyAr":"Pediatrics","specialtyEn":"Pediatrics","address":"Cairo","addressEn":"Cairo","phone":"01000000000"},"schedule":{"opens":"10:00","closes":"18:00","days":[0],"visitTypes":[{"id":"consult","nameAr":"Consultation","nameEn":"Consultation","durationMinutes":15,"priceMinor":10000,"enabled":true}]}}`)
	wantStatus(t, out, 200)
	var raw string
	f.db.QueryRow("SELECT permissions FROM users WHERE username='doctor'").Scan(&raw)
	var permissions []string
	if err := json.Unmarshal([]byte(raw), &permissions); err != nil {
		t.Fatal(err)
	}
	if len(permissions) != len(Permissions) {
		t.Fatalf("catalog incomplete: %v", permissions)
	}
	for _, permission := range permissions {
		if permission == "*" {
			t.Fatal("new account received wildcard")
		}
	}
}

func TestPublicClinicOmitsRetiredPaymentSettingsAndPreservesConfiguredOrigins(t *testing.T) {
	f := fixture(t)
	f.svc.opt.Origins = []string{"http://clinic.local"}
	f.svc.opt.PortalOrigins = func() (string, string) { return "https://staff.clinic.test", "https://guardian.clinic.test" }
	_, err := f.db.Exec("INSERT INTO settings(key,value,updated_at) VALUES('clinic','{}',?),('paymentChannels',?,?),('refundPolicy',?,?)", core.Now(), `[{"id":"on","enabled":true},{"id":"off","enabled":false},{"id":"missing"}]`, core.Now(), `{"requireSeparateApprover":false}`, core.Now())
	if err != nil {
		t.Fatal(err)
	}
	response := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, response, 200)
	v := data(t, response)
	for _, key := range []string{"paymentChannels", "refundPolicy"} {
		if _, present := v[key]; present {
			t.Fatalf("retired %s advertised: %v", key, v[key])
		}
	}
	if v["staffOrigin"] != "https://staff.clinic.test" || v["guardianOrigin"] != "https://guardian.clinic.test" {
		t.Fatalf("portal origins missing: %v", v)
	}
}

func TestPaymentChannelSettingRejectsRetiredFormFields(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/paymentChannels", "channel", `{"version":0,"value":[{"id":"bank","type":"bank_transfer","label":"Bank","beneficiary":"Clinic","account":"123","instructions":"Add your reference","enabled":true}]}`), 400)
}

func TestProductionClinicSettingsRetainLegacyIdentityWithoutLogo(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	f.svc.opt.Development = false
	body := `{"version":0,"value":{"nameAr":"Clinic","nameEn":"Clinic","specialtyAr":"Pediatrics","specialtyEn":"Pediatrics","address":"Cairo","phone":"01000000000","logo":""}}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "production", body), 200)
	var raw string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var clinic map[string]any
	if err := json.Unmarshal([]byte(raw), &clinic); err != nil {
		t.Fatal(err)
	}
	if clinic["nameEn"] != "Clinic" || clinic["phone"] != "01000000000" || clinic["logo"] != "" {
		t.Fatalf("production settings lost legacy identity without a logo: %s", raw)
	}
}
