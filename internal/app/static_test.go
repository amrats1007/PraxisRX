package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestStaticCanonicalShellDocumentDoesNotRedirect(t *testing.T) {
	const document = "<!doctype html><title>Public application shell</title>"
	a := &App{assets: fstest.MapFS{"index.html": {Data: []byte(document)}}}
	for _, method := range []string{http.MethodGet, http.MethodHead} {
		for _, path := range []string{"/", "/index.html", "/index.html?build=one", "/setup"} {
			t.Run(method+" "+path, func(t *testing.T) {
				w := httptest.NewRecorder()
				a.static(w, httptest.NewRequest(method, path, nil))
				if w.Code != http.StatusOK || w.Header().Get("Location") != "" {
					t.Fatalf("public shell must be available without redirects: status=%d location=%q", w.Code, w.Header().Get("Location"))
				}
				if !strings.HasPrefix(w.Header().Get("Content-Type"), "text/html") || w.Header().Get("Cache-Control") != "no-cache" {
					t.Fatalf("unexpected public shell headers: %v", w.Header())
				}
				wantBody := document
				if method == http.MethodHead {
					wantBody = ""
				}
				if w.Body.String() != wantBody {
					t.Fatalf("public shell bytes changed: got %q, want %q", w.Body.String(), wantBody)
				}
			})
		}
	}
}
