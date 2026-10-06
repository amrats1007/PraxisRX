package auth

import (
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestGuardianCannotUseStaffSession(t *testing.T) {
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := New(core.New(db), Options{Development: true})
	mux := http.NewServeMux()
	svc.Register(mux)
	mux.Handle("GET /secret", svc.Middleware("patients.read", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, "secret") }))
	hash, _ := HashPassword("CorrectHorseBattery123!")
	_, err = db.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('g','guardian','guardian','Guardian',?,'[\"patients.read\"]',?)", hash, core.Now())
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/v1/guardian/auth/login", strings.NewReader(`{"username":"guardian","password":"CorrectHorseBattery123!"}`))
	out := httptest.NewRecorder()
	mux.ServeHTTP(out, req)
	if out.Code != 200 {
		t.Fatalf("login %d %s", out.Code, out.Body.String())
	}
	probe := httptest.NewRequest("GET", "/secret", nil)
	for _, c := range out.Result().Cookies() {
		probe.AddCookie(c)
	}
	denied := httptest.NewRecorder()
	mux.ServeHTTP(denied, probe)
	if denied.Code != 401 {
		t.Fatalf("guardian staff access got %d", denied.Code)
	}
}
func TestPasswordHashDoesNotContainPlaintextAndRejectsWrongPassword(t *testing.T) {
	hash, err := HashPassword("CorrectHorseBattery123!")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(hash, "CorrectHorse") {
		t.Fatal("plaintext stored")
	}
	if !VerifyPassword(hash, "CorrectHorseBattery123!") || VerifyPassword(hash, "incorrect") {
		t.Fatal("password verification broken")
	}
}
