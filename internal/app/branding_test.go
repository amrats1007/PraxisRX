package app

import (
	"bytes"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"testing"
)

func logoRequest(t *testing.T, a *App, content []byte, key string) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	f, err := mw.CreateFormFile("file", "clinic.png")
	if err != nil {
		t.Fatal(err)
	}
	f.Write(content)
	mw.Close()
	req := httptest.NewRequest("POST", "/api/v1/setup/branding", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, req)
	return w
}
func TestPublicLogoUsesAnExplicitAssetAndSetupCloses(t *testing.T) {
	a := testApp(t)
	im := image.NewNRGBA(image.Rect(0, 0, 12, 12))
	im.Set(0, 0, color.NRGBA{R: 30, G: 130, B: 110, A: 255})
	var content bytes.Buffer
	if err := png.Encode(&content, im); err != nil {
		t.Fatal(err)
	}
	w := logoRequest(t, a, content.Bytes(), "actual-logo")
	if w.Code != 200 {
		t.Fatalf("upload %d %s", w.Code, w.Body.String())
	}
	var response struct{ Data struct{ ID, URL string } }
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	retry := logoRequest(t, a, content.Bytes(), "actual-logo")
	if retry.Body.String() != w.Body.String() {
		t.Fatal("idempotent logo upload created a different asset")
	}
	pub := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(pub, httptest.NewRequest("GET", response.Data.URL, nil))
	if pub.Code != 200 || pub.Header().Get("Content-Type") != "image/png" || !bytes.Equal(pub.Body.Bytes(), content.Bytes()) {
		t.Fatal("public logo missing or corrupt")
	}
	private, err := a.Vault.Put([]byte("private clinical content"))
	if err != nil {
		t.Fatal(err)
	}
	hidden := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(hidden, httptest.NewRequest("GET", "/api/v1/public/branding/"+private, nil))
	if hidden.Code != 404 || bytes.Contains(hidden.Body.Bytes(), []byte("private clinical")) {
		t.Fatal("public route exposed unregistered vault blob")
	}
	execFixture(t, a, "INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('d','staff','doctor','Doctor','unused',?)", core.Now())
	closed := logoRequest(t, a, content.Bytes(), "closed-logo")
	if closed.Code != 409 {
		t.Fatal("bootstrap logo remains writable after staff creation")
	}
}
func TestLogoRejectsNonImageAndUntrustedBootstrapToken(t *testing.T) {
	a := testApp(t)
	if w := logoRequest(t, a, []byte("<svg onload='bad'></svg>"), "bad"); w.Code != 400 {
		t.Fatal("SVG/active content accepted as logo")
	}
	a.Config.Development = false
	if w := logoRequest(t, a, []byte("fake"), "untrusted"); w.Code != 403 {
		t.Fatal("production bootstrap ignored setup token")
	}
}
