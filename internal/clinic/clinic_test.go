package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type harness struct {
	t   *testing.T
	db  *sql.DB
	mux *http.ServeMux
	e   *core.Engine
}

func setup(t *testing.T) *harness {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, q := range []string{"INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('s','staff','s','Staff','x','2026-10-06T08:00:00Z'),('g','guardian','g','Guardian','x','2026-10-06T08:00:00Z')", "INSERT INTO patients(id,name,created_at) VALUES('p','Child','2026-10-06T08:00:00Z')", "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('b','g','p','parent','s','2026-10-06T08:00:00Z','checked')", "INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v','p','consultation','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'{}','2026-10-06T08:00:00Z')"} {
		if _, err = db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	e := core.New(db)
	e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	New(e).Register(mux, func(_ string, h http.HandlerFunc) http.Handler { return h })
	return &harness{t, db, mux, e}
}
func (h *harness) call(portal, method, path, body, key string) (int, map[string]any) {
	h.t.Helper()
	r := httptest.NewRequest(method, "/api/v1/"+portal+"/"+path, strings.NewReader(body))
	id := "s"
	if portal == "guardian" {
		id = "g"
	}
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: id, Portal: portal, Permissions: []string{"*"}}))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}
func (h *harness) create(path, body, key string) string {
	h.t.Helper()
	code, out := h.call("staff", "POST", path, body, key)
	if code != 200 {
		h.t.Fatalf("%s: %d %v", path, code, out)
	}
	return out["data"].(map[string]any)["id"].(string)
}
func (h *harness) update(path, body, key string) string {
	h.t.Helper()
	code, out := h.call("staff", "PUT", path, body, key)
	if code != 200 {
		h.t.Fatalf("%s: %d %v", path, code, out)
	}
	return out["data"].(map[string]any)["id"].(string)
}
func (h *harness) expectUpdate(path, body, key string, expected int) {
	h.t.Helper()
	code, out := h.call("staff", "PUT", path, body, key)
	if code != expected {
		h.t.Fatalf("%s: %d %v", path, code, out)
	}
}
func (h *harness) savedRecord(id string) {
	h.t.Helper()
	code, out := h.call("staff", "GET", "records/"+id, "", "")
	if code != 200 || out["data"].(map[string]any)["status"] != "saved" {
		h.t.Fatal("record is not saved", code, out)
	}
}
func TestSavedVisibilityAndRestrictedAncestry(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"saved"}}`, "r")
	code, out := h.call("guardian", "GET", "records?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(out)
	}
	h.legacyPrivateRecord(id, "doctor restriction")
	child := h.update("records/"+id, `{"version":2,"body":{"text":"new"}}`, "edit")
	h.savedRecord(child)
	_, out = h.call("guardian", "GET", "records?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("restricted source leaked", out)
	}
}

func TestFinishRequiresActiveRoomAndLeavesSavedRecordsUntouched(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{}}`, "r")
	h.expect("staff", "visits/v/finish", `{"version":1}`, "not-in-room", 409)
	h.savedRecord(id)
	var version int
	h.db.QueryRow("SELECT version FROM records WHERE id=?", id).Scan(&version)
	if version != 1 {
		t.Fatal(version)
	}
}

func TestRestrictedResultInvisible(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "o")
	h.expect("staff", "test-orders/"+id+"/result", `{"version":1,"result":{"value":"normal"}}`, "result", 200)
	h.legacyPrivateOrder(id)
	_, out := h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal(out)
	}
}

func TestHistoricalTransferRefundBound(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO payments(id,patient_id,method,amount_minor,reference,actor_id,created_at) VALUES('old-payment','p','transfer',1000,'REF1','s','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	refund := h.create("refunds", `{"paymentId":"old-payment","amountMinor":800,"reason":"patient request"}`, "refund")
	h.expect("staff", "refunds/"+refund+"/approve", `{"version":1}`, "approve", 200)
	h.expect("staff", "refunds", `{"paymentId":"old-payment","amountMinor":300,"reason":"another request"}`, "too-much", 409)
}
