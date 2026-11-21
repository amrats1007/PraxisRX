package app

import (
	"context"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/platform"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestUpdateMaintenanceBlocksRoutesAndReleasesAfterCommit(t *testing.T) {
	a := testApp(t)
	barrier := &platform.UpdateBarrier{Version: 1, ID: "transaction", TargetVersion: "PraxisRX 1.0.0", TargetSHA256: strings.Repeat("a", 64), Phase: "target-started", Token: strings.Repeat("b", 43)}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return barrier, nil }
	for _, path := range []string{"/api/v1/health", "/api/v1/setup", "/api/v1/staff/events", "/api/v1/guardian/events", "/", "/assets/main.js"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", path, nil)
		a.Handler("development").ServeHTTP(w, r)
		if w.Code != 503 || !strings.Contains(w.Body.String(), "update_maintenance") {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
	}
	if a.updateWorkAllowed() {
		t.Fatal("background allowed under maintenance")
	}
	barrier = nil
	if !a.updateWorkAllowed() {
		t.Fatal("background remained blocked after release")
	}
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/health", nil))
	if w.Code != 200 {
		t.Fatal(w.Code)
	}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, platform.ErrUpdateMaintenance }
	if a.updateWorkAllowed() {
		t.Fatal("broken reference opened background")
	}
}
func TestUpdateReadinessRequiresLoopbackTokenAndNoSecrets(t *testing.T) {
	a := testApp(t)
	if _, err := a.Backup.InitializeRecovery("synthetic test recovery phrase"); err != nil {
		t.Fatal(err)
	}
	b := &platform.UpdateBarrier{Version: 1, ID: "transaction", TargetVersion: "PraxisRX 1.0.0", TargetSHA256: platform.CurrentBuildIdentity().ExecutableSHA256, Phase: "target-started", Token: strings.Repeat("b", 43)}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return b, nil }
	for _, tc := range []struct {
		peer, token string
		status      int
	}{{"192.168.1.20:1234", b.Token, 403}, {"127.0.0.1:1234", "wrong", 403}, {"127.0.0.1:1234", b.Token, 200}, {"[::1]:1234", b.Token, 200}} {
		r := httptest.NewRequest("GET", "/api/v1/public/update-readiness", nil)
		r.RemoteAddr = tc.peer
		r.Header.Set("X-PraxisRX-Update-Token", tc.token)
		r.Header.Set("X-Forwarded-For", "127.0.0.1")
		w := httptest.NewRecorder()
		a.Handler("development").ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatalf("%s: %d %s", tc.peer, w.Code, w.Body.String())
		}
		if strings.Contains(w.Body.String(), b.Token) || strings.Contains(w.Body.String(), "synthetic test") || strings.Contains(w.Body.String(), a.Config.DataDir) {
			t.Fatal("readiness leaked authority")
		}
		if tc.status == 200 {
			var envelope struct {
				Data struct {
					Release                          platform.ReleaseDescriptor
					Database, Keys, Recovery, Backup bool
				}
			}
			if err := json.Unmarshal(w.Body.Bytes(), &envelope); err != nil {
				t.Fatal(err)
			}
			result := envelope.Data
			if !result.Database || !result.Keys || !result.Recovery || !result.Backup || result.Release.Version != "PraxisRX 1.0.0" {
				t.Fatalf("readiness %s", w.Body.String())
			}
		}
	}
	// Rebuilds keep the version: a previous executable with the same version
	// must not report the update ready.
	previous := *b
	previous.TargetSHA256 = strings.Repeat("a", 64)
	a.updateRead = func() (*platform.UpdateBarrier, error) { return &previous, nil }
	stale := httptest.NewRequest("GET", "/api/v1/public/update-readiness", nil)
	stale.RemoteAddr = "127.0.0.1:1234"
	stale.Header.Set("X-PraxisRX-Update-Token", previous.Token)
	staleResponse := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(staleResponse, stale)
	if staleResponse.Code != 503 || !strings.Contains(staleResponse.Body.String(), "update_readiness_unavailable") {
		t.Fatalf("previous executable reported readiness: %d %s", staleResponse.Code, staleResponse.Body.String())
	}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return b, nil }
	// The writer wrapper must suppress real clinical writes until released.
	writer := a.updateWriter(func(ctx context.Context) error {
		_, err := a.Engine.DB.ExecContext(ctx, "INSERT INTO settings(key,value,version,updated_at) VALUES('update-writer','x',1,'now')")
		return err
	})
	if writer(context.Background()) == nil {
		t.Fatal("pending writer ran")
	}
	var n int
	a.Engine.DB.QueryRow("SELECT COUNT(*) FROM settings WHERE key='update-writer'").Scan(&n)
	if n != 0 {
		t.Fatal("pending writer changed DB")
	}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, nil }
	if err := writer(context.Background()); err != nil {
		t.Fatal(err)
	}
	if Version != "1.0.0" {
		t.Fatal("product version changed")
	}
}

func TestUpdateMaintenanceUsesExplicitConfigurationDirectory(t *testing.T) {
	root := t.TempDir()
	configDir := filepath.Join(root, "explicit-config")
	if err := os.MkdirAll(configDir, 0700); err != nil {
		t.Fatal(err)
	}
	c := platform.Runtime{Development: true, DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup"), Listen: "127.0.0.1:8080"}
	a, err := NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	if err := os.WriteFile(filepath.Join(c.DataDir, "update-state.json"), []byte("{invalid data decoy"), 0600); err != nil {
		t.Fatal(err)
	}
	if !a.updateWorkAllowed() {
		t.Fatal("maintenance inferred from arbitrary data directory")
	}
	if err := os.WriteFile(filepath.Join(configDir, "update-state.json"), []byte("{invalid config authority"), 0600); err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, httptest.NewRequest("GET", "/api/v1/health", nil))
	if w.Code != 503 || a.updateWorkAllowed() {
		t.Fatal("explicit config pending state ignored")
	}
}
