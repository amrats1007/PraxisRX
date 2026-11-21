package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
)

type defaultPolicyRow struct {
	ID, Kind, Language, Title, Content, CreatedAt string
	Version, Published                            int
}

func defaultPolicyRuntime(t *testing.T) (platform.Runtime, string) {
	t.Helper()
	root := t.TempDir()
	configDir := filepath.Join(root, "config")
	if err := os.MkdirAll(configDir, 0700); err != nil {
		t.Fatal(err)
	}
	return platform.Runtime{Development: true, DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup"), Listen: "127.0.0.1:8080"}, configDir
}

func defaultPolicyDatabase(t *testing.T, c platform.Runtime) *sql.DB {
	t.Helper()
	if _, err := platform.OpenVaultWithState(c.DataDir, c.StateDir, true, true); err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func defaultPolicyExec(t *testing.T, db *sql.DB, query string, args ...any) {
	t.Helper()
	if _, err := db.Exec(query, args...); err != nil {
		t.Fatal(err)
	}
}

func defaultPolicyRows(t *testing.T, db *sql.DB) []defaultPolicyRow {
	t.Helper()
	rows, err := db.Query("SELECT id,kind,language,title,content,version,published,created_at FROM policies ORDER BY kind,language,version")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	result := []defaultPolicyRow{}
	for rows.Next() {
		var p defaultPolicyRow
		if err := rows.Scan(&p.ID, &p.Kind, &p.Language, &p.Title, &p.Content, &p.Version, &p.Published, &p.CreatedAt); err != nil {
			t.Fatal(err)
		}
		result = append(result, p)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return result
}

func defaultPolicyCount(t *testing.T, db *sql.DB, query string) int {
	t.Helper()
	var count int
	if err := db.QueryRow(query).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func defaultPolicyGet(a *App, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w
}

func assertSixDefaultPolicies(t *testing.T, policies []defaultPolicyRow) {
	t.Helper()
	want := map[string]bool{"terms/ar": true, "terms/en": true, "privacy/ar": true, "privacy/en": true, "refund/ar": true, "refund/en": true}
	if len(policies) != 6 {
		t.Fatalf("wanted six published defaults, got %d: %+v", len(policies), policies)
	}
	for _, p := range policies {
		key := p.Kind + "/" + p.Language
		if !want[key] {
			t.Fatalf("unexpected or duplicate policy %s", key)
		}
		delete(want, key)
		if p.ID == "" || strings.TrimSpace(p.Title) == "" || strings.TrimSpace(p.Content) == "" || p.CreatedAt == "" || p.Version != 1 || p.Published != 1 {
			t.Fatalf("incomplete published default: %+v", p)
		}
	}
}

func assertPublicDefaults(t *testing.T, a *App) {
	t.Helper()
	assertPublicDefaultsResponse(t, defaultPolicyGet(a, "/api/v1/public/policies"))
}

func assertPublicDefaultsResponse(t *testing.T, w *httptest.ResponseRecorder) {
	t.Helper()
	if w.Code != http.StatusOK {
		t.Fatalf("public policies: %d %s", w.Code, w.Body.String())
	}
	var response struct {
		Data []struct {
			ID, Kind, Language, Title, Content, CreatedAt string
			Version                                       int
			Published                                     bool
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	policies := make([]defaultPolicyRow, 0, len(response.Data))
	for _, p := range response.Data {
		published := 0
		if p.Published {
			published = 1
		}
		policies = append(policies, defaultPolicyRow{ID: p.ID, Kind: p.Kind, Language: p.Language, Title: p.Title, Content: p.Content, CreatedAt: p.CreatedAt, Version: p.Version, Published: published})
	}
	assertSixDefaultPolicies(t, policies)
}

func TestDefaultPoliciesArePublishedAtStartupBeforeStaffSetupAndStableAcrossRestart(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a, err := NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if a != nil {
			a.Close()
		}
	}()
	// Check the database before the first request, so lazy request seeding alone
	// cannot satisfy the startup requirement.
	before := defaultPolicyRows(t, a.Engine.DB)
	assertSixDefaultPolicies(t, before)
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM users"); n != 0 {
		t.Fatalf("startup created %d accounts", n)
	}
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM acknowledgements"); n != 0 {
		t.Fatalf("startup created %d acknowledgements without consent", n)
	}
	assertPublicDefaults(t, a)
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	a, err = NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	assertPublicDefaults(t, a)
	if after := defaultPolicyRows(t, a.Engine.DB); !reflect.DeepEqual(after, before) {
		t.Fatalf("restart changed policy IDs, content, versions, publication, or timestamps:\nbefore: %+v\nafter: %+v", before, after)
	}
}

func TestDefaultPoliciesPreserveLegacyKindsDraftsAndAcknowledgements(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	db := defaultPolicyDatabase(t, c)
	defaultPolicyExec(t, db, "INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('legacy-guardian','guardian','legacy','Legacy guardian','fixture','2020-01-01T00:00:00Z')")
	defaultPolicyExec(t, db, "INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('legacy-terms','terms','en','Clinic terms','Custom published clinic terms',3,1,'2020-01-02T00:00:00Z')")
	defaultPolicyExec(t, db, "INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('legacy-terms-draft','terms','en','Next terms','Custom pending terms',4,0,'2020-02-02T00:00:00Z')")
	defaultPolicyExec(t, db, "INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('legacy-privacy-draft','privacy','ar','Clinic privacy draft','Custom pending privacy',2,0,'2020-03-02T00:00:00Z')")
	defaultPolicyExec(t, db, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('legacy-guardian','legacy-terms','2020-01-03T00:00:00Z')")
	before := defaultPolicyRows(t, db)
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	a, err := NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	all := defaultPolicyRows(t, a.Engine.DB)
	legacy := []defaultPolicyRow{}
	refundLanguages := map[string]bool{}
	for _, p := range all {
		if p.Kind != "refund" {
			legacy = append(legacy, p)
			continue
		}
		if p.Version != 1 || p.Published != 1 {
			t.Fatalf("absent refund kind not published at version 1: %+v", p)
		}
		refundLanguages[p.Language] = true
	}
	if !reflect.DeepEqual(legacy, before) {
		t.Fatalf("seed changed or translated a legacy kind:\nbefore: %+v\nafter: %+v", before, legacy)
	}
	if len(all) != 5 || !reflect.DeepEqual(refundLanguages, map[string]bool{"ar": true, "en": true}) {
		t.Fatalf("only the wholly absent refund kind should receive two defaults: %+v", all)
	}
	var user, policy, acknowledged string
	if err := a.Engine.DB.QueryRow("SELECT user_id,policy_id,acknowledged_at FROM acknowledgements").Scan(&user, &policy, &acknowledged); err != nil {
		t.Fatal(err)
	}
	if user != "legacy-guardian" || policy != "legacy-terms" || acknowledged != "2020-01-03T00:00:00Z" || defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM acknowledgements") != 1 {
		t.Fatal("seed changed existing consent or created consent for new defaults")
	}
}

func defaultPolicyBlockedStartup(t *testing.T, c platform.Runtime, configDir string) *App {
	t.Helper()
	// Unreadable or malformed installer authority must defer policy writes just
	// as a pending update does, while still allowing the process to start.
	if err := os.WriteFile(filepath.Join(configDir, "setup-state.json"), []byte("{invalid installer authority"), 0600); err != nil {
		t.Fatal(err)
	}
	a, err := NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	return a
}

func TestDefaultPoliciesWaitForUpdateAuthorityAndSeedBeforeFirstReleasedRequest(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a := defaultPolicyBlockedStartup(t, c, configDir)
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM policies"); n != 0 {
		t.Fatalf("startup wrote %d policies despite authority error", n)
	}
	w := defaultPolicyGet(a, "/api/v1/public/policies")
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "update_maintenance") {
		t.Fatalf("authority error did not block route: %d %s", w.Code, w.Body.String())
	}
	barrier := &platform.UpdateBarrier{Version: 1, ID: "86af8e90-76ca-4a08-b5a3-652b88c5bf2d", TargetVersion: "PraxisRX 1.0.0", TargetSHA256: platform.CurrentBuildIdentity().ExecutableSHA256, Phase: "target-started", Token: strings.Repeat("b", 43)}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return barrier, nil }
	w = defaultPolicyGet(a, "/api/v1/public/policies")
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "update_maintenance") {
		t.Fatalf("pending update did not block route: %d %s", w.Code, w.Body.String())
	}
	if _, err := a.Backup.InitializeRecovery("synthetic default-policy test recovery phrase"); err != nil {
		t.Fatal(err)
	}
	readiness := httptest.NewRequest(http.MethodGet, "/api/v1/public/update-readiness", nil)
	readiness.RemoteAddr = "127.0.0.1:1234"
	readiness.Header.Set("X-PraxisRX-Update-Token", barrier.Token)
	w = httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, readiness)
	if w.Code != http.StatusOK {
		t.Fatalf("authorized maintenance readiness failed: %d %s", w.Code, w.Body.String())
	}
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM policies"); n != 0 {
		t.Fatalf("maintenance or readiness request wrote %d policies", n)
	}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, nil }
	// The first normal response must already contain the seeded policies.
	assertPublicDefaults(t, a)
	before := defaultPolicyRows(t, a.Engine.DB)
	assertPublicDefaults(t, a)
	if after := defaultPolicyRows(t, a.Engine.DB); !reflect.DeepEqual(after, before) {
		t.Fatal("later normal request changed seeded policies")
	}
}

func TestDefaultPoliciesRecheckMaintenanceBeforeDeferredSeed(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a := defaultPolicyBlockedStartup(t, c, configDir)
	barrier := &platform.UpdateBarrier{Version: 1, ID: "86af8e90-76ca-4a08-b5a3-652b88c5bf2d", TargetVersion: "PraxisRX 1.0.0", TargetSHA256: strings.Repeat("a", 64), Phase: "target-started", Token: strings.Repeat("b", 43)}
	reads := 0
	a.updateRead = func() (*platform.UpdateBarrier, error) {
		reads++
		if reads == 1 {
			return nil, nil
		}
		return barrier, nil
	}
	w := defaultPolicyGet(a, "/api/v1/public/policies")
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "update_maintenance") {
		t.Fatalf("maintenance appearing after request admission did not stop seed: %d %s", w.Code, w.Body.String())
	}
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM policies"); n != 0 {
		t.Fatalf("second maintenance check permitted %d policy inserts", n)
	}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, nil }
	assertPublicDefaults(t, a)
	assertSixDefaultPolicies(t, defaultPolicyRows(t, a.Engine.DB))
}

func TestDefaultPoliciesRetryDeferredTransactionAfterInsertionFailure(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	db := defaultPolicyDatabase(t, c)
	// Reject the second insert independently of the default insertion order;
	// the first insert must be rolled back rather than left as a partial seed.
	defaultPolicyExec(t, db, `CREATE TRIGGER fail_default_policy_seed BEFORE INSERT ON policies WHEN (SELECT COUNT(*) FROM policies)=1 BEGIN SELECT RAISE(ABORT,'synthetic transient seed failure'); END`)
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	a := defaultPolicyBlockedStartup(t, c, configDir)
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, nil }
	w := defaultPolicyGet(a, "/api/v1/public/policies")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("seed failure did not fail first normal request: %d %s", w.Code, w.Body.String())
	}
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM policies"); n != 0 {
		t.Fatalf("failed seed retained %d policies from a partial transaction", n)
	}
	defaultPolicyExec(t, a.Engine.DB, "DROP TRIGGER fail_default_policy_seed")
	assertPublicDefaults(t, a)
	assertSixDefaultPolicies(t, defaultPolicyRows(t, a.Engine.DB))
}

func TestDefaultPoliciesConcurrentFirstReleasedRequestsPublishOneStableSet(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a := defaultPolicyBlockedStartup(t, c, configDir)
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, nil }
	start := make(chan struct{})
	responses := make(chan *httptest.ResponseRecorder, 4)
	for i := 0; i < 4; i++ {
		go func() {
			<-start
			responses <- defaultPolicyGet(a, "/api/v1/public/policies")
		}()
	}
	close(start)
	completed := make([]*httptest.ResponseRecorder, 4)
	for i := 0; i < 4; i++ {
		completed[i] = <-responses
	}
	for _, response := range completed {
		assertPublicDefaultsResponse(t, response)
	}
	before := defaultPolicyRows(t, a.Engine.DB)
	assertSixDefaultPolicies(t, before)
	assertPublicDefaults(t, a)
	if after := defaultPolicyRows(t, a.Engine.DB); !reflect.DeepEqual(after, before) {
		t.Fatal("concurrent first requests or the following request changed the seeded set")
	}
}
