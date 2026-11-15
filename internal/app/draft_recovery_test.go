package app

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestDraftRecoveryRefusesAuthorityChangedBeforeDisclosure(t *testing.T) {
	for _, permissions := range []string{`[]`, `["patients.create"]`} {
		t.Run(permissions, func(t *testing.T) {
			a := testApp(t)
			client := fileActor(t, a, "draft-disclosure-race", "staff", []string{"clinical.create"})
			r := httptest.NewRequest("GET", "/api/v1/staff/drafts/key", nil)
			r.AddCookie(client.cookie)
			actor, _, err := a.Auth.SessionActor(r, "staff")
			if err != nil {
				t.Fatal(err)
			}
			checks := 0
			ctx := core.WithActor(r.Context(), actor)
			ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
				checks++
				if checks == 2 {
					_, err := tx.Exec("UPDATE users SET permissions=? WHERE id=?", permissions, actor.ID)
					return err
				}
				return nil
			})
			out := httptest.NewRecorder()
			a.draftRecoveryKey(out, r.WithContext(ctx))
			if checks != 2 {
				t.Fatalf("disclosure rechecks=%d, want 2", checks)
			}
			fileStatus(t, out, http.StatusForbidden)
			if strings.Contains(out.Body.String(), `"key":`) {
				t.Fatal("obsolete authority key disclosed")
			}
		})
	}
}

func TestDraftRecoveryKeysAreAccountBoundAndNeverCached(t *testing.T) {
	a := testApp(t)
	first := fileActor(t, a, "draft-first", "staff", []string{"clinical.create"})
	second := fileActor(t, a, "draft-second", "staff", []string{"clinical.create"})
	read := func(c fileClient) string {
		t.Helper()
		out := fileJSON(t, a, c, "GET", "/api/v1/staff/drafts/key", "", "")
		fileStatus(t, out, http.StatusOK)
		if out.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("draft key can be cached")
		}
		return fileData(t, out)["key"].(string)
	}
	key := read(first)
	if len(key) < 40 || key != read(first) || key == read(second) {
		t.Fatal("recovery key is unstable or shared between accounts")
	}
	var raw string
	if err := a.Engine.DB.QueryRow("SELECT value FROM settings WHERE key='draftRecovery.keyBlob'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(raw, key) {
		t.Fatal("plaintext recovery key persisted in database")
	}
	if _, err := a.Engine.DB.Exec(`UPDATE users SET permissions='["patients.create"]' WHERE id='draft-first'`); err != nil {
		t.Fatal(err)
	}
	if key == read(first) {
		t.Fatal("changed authority retained the key to old medical drafts")
	}
	withoutAccess := fileActor(t, a, "draft-no-access", "staff", []string{})
	fileStatus(t, fileJSON(t, a, withoutAccess, "GET", "/api/v1/staff/drafts/key", "", ""), http.StatusForbidden)
	if _, err := a.Engine.DB.Exec("UPDATE users SET active=0 WHERE id='draft-first'"); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, first, "GET", "/api/v1/staff/drafts/key", "", ""), http.StatusUnauthorized)
}
