package app

import (
	"crypto/sha256"
	"encoding/base64"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/misktech/praxisrx/internal/platform"
)

func TestStartupScriptPolicyAllowsOnlyBundledBootstrap(t *testing.T) {
	const script = "window.fixtureReady = true;\nwindow.secondLine = true;\n"
	for _, tc := range []struct {
		name    string
		assets  fs.FS
		bundled bool
	}{
		{"bundled", fstest.MapFS{"startup.js": {Data: []byte(script)}}, true},
		{"Windows line endings", fstest.MapFS{"startup.js": {Data: []byte(strings.ReplaceAll(script, "\n", "\r\n"))}}, true},
		{"carriage returns", fstest.MapFS{"startup.js": {Data: []byte(strings.ReplaceAll(script, "\n", "\r"))}}, true},
		{"missing", fstest.MapFS{}, false},
		{"no assets", nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			mux := http.NewServeMux()
			mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })
			a := &App{Config: platform.Runtime{Development: true}, assets: tc.assets, mux: mux, policyDefaultsReady: true,
				updateRead: func() (*platform.UpdateBarrier, error) { return nil, nil }}
			w := httptest.NewRecorder()
			a.Handler("development").ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
			if w.Code != http.StatusOK {
				t.Fatalf("status %d", w.Code)
			}
			policy := w.Header().Get("Content-Security-Policy")
			sources := strings.Split(strings.Split(policy, "script-src ")[1], ";")[0]
			want := "'self'"
			if tc.bundled {
				digest := sha256.Sum256([]byte(script))
				want += " 'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
			}
			if sources != want {
				t.Fatalf("script sources %q, want %q", sources, want)
			}
		})
	}
}
