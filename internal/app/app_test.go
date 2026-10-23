package app

import (
	"context"
	"github.com/misktech/praxisrx/internal/platform"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestStartupRegistersPublicAndPortalRoutes(t *testing.T) {
	root := t.TempDir()
	a, err := New(context.Background(), platform.Runtime{Development: true, DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup"), Listen: "127.0.0.1:8080"}, fstest.MapFS{"index.html": {Data: []byte("test assets")}})
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	for _, tc := range []struct {
		path   string
		status int
	}{{"/api/v1/setup", 200}, {"/api/v1/health", 200}, {"/api/v1/staff/patients", 401}, {"/api/v1/guardian/records", 403}, {"/api/v1/unknown", 404}} {
		r := httptest.NewRequest("GET", tc.path, nil)
		w := httptest.NewRecorder()
		a.Handler("development").ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Fatalf("%s: got%d want%d %s", tc.path, w.Code, tc.status, w.Body.String())
		}
	}
}
