package app

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/misktech/praxisrx/internal/platform"
)

func TestPWAManifestUsesCurrentOriginForInstalledAppDetection(t *testing.T) {
	for _, tc := range []struct {
		target, id  string
		development bool
	}{
		{"https://PraxisRX:8443/manifest.webmanifest?v=7", "https://PraxisRX:8443/", false},
		{"http://staff.example/manifest.webmanifest", "https://staff.example/", false},
		{"http://127.0.0.1:8080/manifest.webmanifest", "http://127.0.0.1:8080/", true},
	} {
		t.Run(tc.target, func(t *testing.T) {
			a := &App{Config: platform.Runtime{Development: tc.development}, assets: fstest.MapFS{"manifest.webmanifest": {Data: []byte(`{"id":"/","name":"PraxisRX","scope":"/","start_url":"/","icons":[{"src":"/icon.png"}],"related_applications":[{"platform":"webapp","url":"/manifest.webmanifest","id":"/"}]}`)}}}
			w := httptest.NewRecorder()
			a.static(w, httptest.NewRequest("GET", tc.target, nil))
			if w.Code != 200 {
				t.Fatalf("status %d: %s", w.Code, w.Body.String())
			}
			var manifest struct {
				ID      string `json:"id"`
				Name    string `json:"name"`
				Related []struct {
					Platform string `json:"platform"`
					URL      string `json:"url"`
					ID       string `json:"id"`
				} `json:"related_applications"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &manifest); err != nil {
				t.Fatal(err)
			}
			if manifest.ID != "/" || manifest.Name != "PraxisRX" || len(manifest.Related) != 1 || manifest.Related[0].ID != tc.id || manifest.Related[0].Platform != "webapp" || manifest.Related[0].URL != "/manifest.webmanifest" {
				t.Fatalf("incorrect manifest: %s", w.Body.String())
			}
			if w.Header().Get("Cache-Control") != "no-cache" {
				t.Fatal("manifest must revalidate")
			}
			head := httptest.NewRecorder()
			a.static(head, httptest.NewRequest("HEAD", tc.target, nil))
			if head.Code != 200 || head.Body.Len() != 0 {
				t.Fatalf("incorrect HEAD: %d %s", head.Code, head.Body.String())
			}
		})
	}
}
