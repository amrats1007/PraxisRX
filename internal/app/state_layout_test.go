package app

import (
	"context"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

func TestStartupBootstrapTokenUsesStateDirectory(t *testing.T) {
	base := t.TempDir()
	data, state := filepath.Join(base, "data"), filepath.Join(base, "state")
	c := platform.Runtime{Development: true, DataDir: data, StateDir: state, BackupDir: filepath.Join(base, "backups")}
	a, err := New(context.Background(), c, nil)
	if err != nil {
		t.Fatal(err)
	}
	tokenPath := filepath.Join(state, "bootstrap.token")
	first, err := os.ReadFile(tokenPath)
	if err != nil || len(first) == 0 {
		t.Fatalf("state token unavailable: %v", err)
	}
	if _, err = os.Stat(filepath.Join(data, "bootstrap.token")); !os.IsNotExist(err) {
		t.Fatalf("token in data directory: %v", err)
	}
	if err = a.Close(); err != nil {
		t.Fatal(err)
	}
	a, err = New(context.Background(), c, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	second, err := os.ReadFile(tokenPath)
	if err != nil || string(second) != string(first) {
		t.Fatalf("restart replaced bootstrap token: %v", err)
	}
	// Exercise the production setup token consumer after creating isolated
	// development fixtures; a valid state token must reach input validation.
	a.Config.Development = false
	r := httptest.NewRequest("POST", "/api/v1/setup/branding", strings.NewReader(""))
	r.Header.Set("X-Setup-Token", string(first))
	w := httptest.NewRecorder()
	a.setupLogo(w, r)
	if w.Code != 400 {
		t.Fatalf("state bootstrap token not authorized: %d %s", w.Code, w.Body.String())
	}
}

func TestRecoveryDownloadReadsPackageFromStateDirectory(t *testing.T) {
	base := t.TempDir()
	a, err := New(context.Background(), platform.Runtime{Development: true, DataDir: filepath.Join(base, "data"), StateDir: filepath.Join(base, "state"), BackupDir: filepath.Join(base, "backups")}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	if _, err = a.Engine.DB.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('test:operator','staff','test:operator','Operator','hash','[]','now'); INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('test:operator','admin')`); err != nil {
		t.Fatal(err)
	}
	operator := core.Actor{ID: "test:operator", Portal: "staff"}
	if err := core.ApplyApplicationAccess(t.Context(), a.Engine.DB, &operator); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/v1/staff/backups/recovery", strings.NewReader(`{"passphrase":"isolated clinic recovery passphrase"}`))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Idempotency-Key", "state-recovery-test")
	r = r.WithContext(core.WithActor(r.Context(), operator))
	w := httptest.NewRecorder()
	a.recovery(w, r)
	if w.Code != 200 || w.Header().Get("Content-Type") != "application/octet-stream" {
		t.Fatalf("state package download failed: %d %s", w.Code, w.Body.String())
	}
	if err = a.Backup.AuthorizeRecovery(w.Body.Bytes(), "isolated clinic recovery passphrase"); err != nil {
		t.Fatalf("downloaded package is not usable: %v", err)
	}
}
