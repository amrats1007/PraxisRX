package app

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func commandReceiptHTTPFixture(t *testing.T) (*App, fileClient) {
	t.Helper()
	a := testApp(t)
	client := fileActor(t, a, "receipt-owner", "staff", []string{"patients.create", "patients.read"})
	r := httptest.NewRequest("GET", "/api/v1/staff/command-receipts/lost-response", nil)
	r.AddCookie(client.cookie)
	actor, _, err := a.Auth.SessionActor(r, "staff")
	if err != nil {
		t.Fatal(err)
	}
	ctx := core.WithPermissionResolver(t.Context(), func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"patients.create"}, nil
	})
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return []string{"patients"}, nil })
	_, err = a.Engine.Command(ctx, actor, "lost-response", "patient.create", "receipt-http-patient", nil, func(tx *sql.Tx) (any, error) {
		if _, err := tx.Exec(`INSERT INTO patients(id,name,created_at) VALUES('receipt-http-patient','SYNTHETIC PRIVATE NAME',?)`, core.Now()); err != nil {
			return nil, err
		}
		if err := a.Engine.GuardDataMutation(ctx, tx, core.DataResource{ApplicationID: "patients", Type: "patient", ID: "receipt-http-patient"}); err != nil {
			return nil, err
		}
		return map[string]string{"name": "SYNTHETIC PRIVATE NAME", "secret": "PRIVATE ORIGINAL RESPONSE"}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return a, client
}

func TestCommandReceiptHTTPReturnsOnlyOwnCommittedMetadataAndUnresolvedAbsence(t *testing.T) {
	a, owner := commandReceiptHTTPFixture(t)
	read := func(c fileClient, key string) *httptest.ResponseRecorder {
		return fileJSON(t, a, c, "GET", "/api/v1/staff/command-receipts/"+key, "", "")
	}
	out := read(owner, "lost-response")
	fileStatus(t, out, http.StatusOK)
	if out.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("command receipt can be cached")
	}
	data := fileData(t, out)
	if data["status"] != "committed" || data["action"] != "patient.create" || data["resource"] != "receipt-http-patient" || data["recordedAt"] == "" || len(data) != 4 {
		t.Fatalf("unexpected receipt: %v", data)
	}
	for _, private := range []string{"SYNTHETIC PRIVATE NAME", "PRIVATE ORIGINAL RESPONSE", "payload", "committedAt"} {
		if strings.Contains(out.Body.String(), private) {
			t.Fatal("cached response or inaccurate timestamp disclosed")
		}
	}
	other := fileActor(t, a, "receipt-other", "staff", []string{"patients.create"})
	for _, entry := range []struct {
		client fileClient
		key    string
	}{{owner, "missing"}, {other, "lost-response"}} {
		out := read(entry.client, entry.key)
		fileStatus(t, out, 200)
		data := fileData(t, out)
		if data["status"] != "unresolved" || len(data) != 1 {
			t.Fatalf("missing or foreign command leaked: %v", data)
		}
	}
	fileStatus(t, read(fileClient{}, "lost-response"), http.StatusUnauthorized)
	fileStatus(t, read(owner, strings.Repeat("a", 129)), http.StatusBadRequest)
}

func TestCommandReceiptHTTPRevokedExpiredDisabledAndClosedAuthorityDiscloseNothing(t *testing.T) {
	for _, change := range []string{"permission revoked", "session revoked", "expired", "disabled", "data closed", "legacy metadata"} {
		t.Run(change, func(t *testing.T) {
			a, owner := commandReceiptHTTPFixture(t)
			query := ""
			want := 403
			switch change {
			case "permission revoked":
				query = `UPDATE users SET permissions='["patients.read"]' WHERE id='receipt-owner'`
			case "session revoked":
				query = `DELETE FROM sessions WHERE user_id='receipt-owner'`
				want = 401
			case "expired":
				query = `UPDATE sessions SET expires_at='2000-01-01T00:00:00Z' WHERE user_id='receipt-owner'`
				want = 401
			case "disabled":
				query = `UPDATE users SET active=0 WHERE id='receipt-owner'`
				want = 401
			case "data closed":
				query = `INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('patients','patient','receipt-http-patient',1,1)`
				want = 423
			case "legacy metadata":
				query = `DELETE FROM command_access WHERE actor_id='receipt-owner' AND command_key='lost-response'`
			}
			execFixture(t, a, query)
			out := fileJSON(t, a, owner, "GET", "/api/v1/staff/command-receipts/lost-response", "", "")
			fileStatus(t, out, want)
			for _, private := range []string{"receipt-http-patient", "patient.create", "SYNTHETIC PRIVATE NAME", "PRIVATE ORIGINAL RESPONSE", `"data"`, `"details"`} {
				if strings.Contains(out.Body.String(), private) {
					t.Fatalf("denial disclosed stored metadata: %s", out.Body.String())
				}
			}
			if out.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("receipt denial can be cached")
			}
		})
	}
}
