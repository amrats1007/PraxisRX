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

func TestReadOnlySettingsAndAccountsCannotMutateOrAcquireRights(t *testing.T) {
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "read.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	permissions := []string{"settings.read", "users.read"}
	_, err = db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('reader','staff','reader','Reader','x',?,?)`, core.JSON(permissions), core.Now())
	if err != nil {
		t.Fatal(err)
	}
	svc := New(core.New(db), Options{Development: true, Origins: []string{"http://localhost:5173"}})
	session := httptest.NewRecorder()
	csrf, err := svc.session(session, core.Actor{ID: "reader", Portal: "staff", Permissions: permissions})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	svc.Register(mux)
	for _, tc := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "/api/v1/staff/settings", "", 200}, {"GET", "/api/v1/staff/users", "", 200}, {"GET", "/api/v1/staff/permissions", "", 200}, {"GET", "/api/v1/staff/policies", "", 200},
		{"PUT", "/api/v1/staff/settings/clinic", `{"version":0,"value":{}}`, 403}, {"POST", "/api/v1/staff/users", `{}`, 403}, {"POST", "/api/v1/staff/policies", `{}`, 403},
	} {
		req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(tc.body))
		req.Header.Set("Origin", "http://localhost:5173")
		req.Header.Set("X-CSRF-Token", csrf)
		for _, cookie := range session.Result().Cookies() {
			req.AddCookie(cookie)
		}
		out := httptest.NewRecorder()
		mux.ServeHTTP(out, req)
		if out.Code != tc.status {
			t.Fatalf("%s %s =>%d %s", tc.method, tc.path, out.Code, out.Body.String())
		}
	}
	var stored string
	db.QueryRow(`SELECT permissions FROM users WHERE id='reader'`).Scan(&stored)
	if stored != core.JSON(permissions) {
		t.Fatal("read rights expanded implicitly", stored)
	}
}
