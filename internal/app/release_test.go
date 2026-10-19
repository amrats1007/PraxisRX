package app

import (
	"context"
	"github.com/misktech/praxisrx/internal/platform"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMissingHistoricalDatabaseNeverInitializesEmptyClinic(t *testing.T) {
	root := t.TempDir()
	c := platform.Runtime{Development: true, DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup"), Listen: "127.0.0.1:8080"}
	a, err := New(context.Background(), c, nil)
	if err != nil {
		t.Fatal(err)
	}
	a.Close()
	if err = os.Rename(filepath.Join(c.DataDir, "clinic.db"), filepath.Join(c.DataDir, "retained-clinic.db")); err != nil {
		t.Fatal(err)
	}
	_, err = New(context.Background(), c, nil)
	if err == nil {
		t.Fatal("missing historical database silently replaced")
	}
	if _, err = os.Stat(filepath.Join(c.DataDir, "clinic.db")); !os.IsNotExist(err) {
		t.Fatal("missing database was recreated")
	}
}
func TestPortableExportFailureReturnsActionableErrorBeforeHeaders(t *testing.T) {
	a := testApp(t)
	manager := fileActor(t, a, "backup-manager", "staff", []string{"backup.manage", "backup.create"})
	w := fileJSON(t, a, manager, "POST", "/api/v1/staff/backups/export", "export-test", "{}")
	if w.Code != 503 || !strings.Contains(w.Body.String(), "backup_export_failed") {
		t.Fatalf("expected safe failure, got %d %s", w.Code, w.Body.String())
	}
	if strings.Contains(w.Header().Get("Content-Type"), "zip") {
		t.Fatal("failed export advertised as valid ZIP")
	}
}

func TestPortableExportRequiresManagementBeyondSnapshotCreation(t *testing.T) {
	a := testApp(t)
	if _, err := a.Backup.InitializeRecovery("synthetic portable export recovery phrase"); err != nil {
		t.Fatal(err)
	}
	creator := fileActor(t, a, "backup-creator", "staff", []string{"backup.create"})
	reader := fileActor(t, a, "backup-reader", "staff", []string{"backup.read"})
	manager := fileActor(t, a, "backup-manager", "staff", []string{"backup.manage", "backup.create"})
	if out := fileJSON(t, a, creator, "POST", "/api/v1/staff/backups/export", "creator-export", "{}"); out.Code != 403 {
		t.Fatalf("snapshot creator exported portable backup: HTTP %d", out.Code)
	}
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/backups/export", "reader-export", "{}"), 403)
	out := fileJSON(t, a, manager, "POST", "/api/v1/staff/backups/export", "manager-export", "{}")
	fileStatus(t, out, 200)
	if out.Header().Get("Content-Type") != "application/zip" || !strings.HasPrefix(out.Body.String(), "PK") {
		t.Fatal("authorized portable export did not return a ZIP archive")
	}
}
func TestRemoteAccessRequiresExplicitEnablementAndExactOrigin(t *testing.T) {
	a := testApp(t)
	a.Config.StaffOrigin = "https://staff.clinic.example"
	a.Config.GuardianOrigin = "https://guardian.clinic.example"
	for _, tc := range []struct {
		path, host, remote string
		status             int
	}{{"/api/v1/staff/auth/me", "staff.clinic.example", "127.0.0.1:1000", 403}, {"/api/v1/staff/auth/me", "wrong.example", "127.0.0.1:1000", 403}, {"/api/v1/guardian/records", "staff.clinic.example", "127.0.0.1:1000", 404}, {"/api/v1/health", "staff.clinic.example", "192.168.1.20:1000", 403}} {
		r := httptest.NewRequest("GET", tc.path, nil)
		r.Host = tc.host
		r.RemoteAddr = tc.remote
		w := httptest.NewRecorder()
		a.Handler("remote-staff").ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatalf("%s:%s got%d want%d", tc.path, tc.host, w.Code, tc.status)
		}
	}
	execFixture(t, a, "INSERT INTO settings(key,value,version,updated_at) VALUES('security','{\"remoteStaffEnabled\":true}',1,'now')")
	r := httptest.NewRequest("GET", "/api/v1/staff/auth/me", nil)
	r.Host = "staff.clinic.example"
	r.RemoteAddr = "127.0.0.1:1000"
	w := httptest.NewRecorder()
	a.Handler("remote-staff").ServeHTTP(w, r)
	if w.Code != 401 {
		t.Fatalf("enabled remote bypassed authentication: %d", w.Code)
	}
}
func TestProductionClinicalWritesRequireInitialBackup(t *testing.T) {
	a := testApp(t)
	a.Config.Development = false
	r := httptest.NewRequest("POST", "/api/v1/staff/patients", strings.NewReader("{}"))
	w := httptest.NewRecorder()
	a.Handler("lan").ServeHTTP(w, r)
	if w.Code != 503 || !strings.Contains(w.Body.String(), "backup_setup_required") {
		t.Fatalf("write not blocked without backup: %d %s", w.Code, w.Body.String())
	}
}
