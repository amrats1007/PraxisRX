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
func TestSignedVisibilityAndRestrictedAncestry(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"draft"}}`, "r")
	code, out := h.call("guardian", "GET", "records?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 0 {
		t.Fatal(out)
	}
	h.call("staff", "POST", "records/"+id+"/sign", `{"version":1}`, "sign")
	_, out = h.call("guardian", "GET", "records?patientId=p", "", "")
	if len(out["data"].([]any)) != 1 {
		t.Fatal(out)
	}
	h.call("staff", "POST", "records/"+id+"/restrict", `{"version":2,"restricted":true,"reason":"doctor restriction"}`, "restrict")
	child := h.create("records/"+id+"/amend", `{"version":3,"body":{"text":"new"},"reason":"correction"}`, "amend")
	h.call("staff", "POST", "records/"+child+"/sign", `{"version":1}`, "sign2")
	_, out = h.call("guardian", "GET", "records?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("restricted source leaked", out)
	}
}
func TestFinalizationDoesNotExitRoomOrCompleteTask(t *testing.T) {
	h := setup(t)
	h.db.Exec("INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T08:00:00Z','s')")
	h.db.Exec("INSERT INTO tasks(id,patient_id,visit_id,title,kind,created_at) VALUES('task','p','v','Followup','check','2026-10-06T08:00:00Z')")
	h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{}}`, "r")
	code, out := h.call("staff", "POST", "visits/v/finalize", `{"version":1}`, "f")
	if code != 200 {
		t.Fatal(out)
	}
	var signed, active, pending int
	h.db.QueryRow("SELECT COUNT(*) FROM records WHERE status='signed'").Scan(&signed)
	h.db.QueryRow("SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL").Scan(&active)
	h.db.QueryRow("SELECT COUNT(*) FROM tasks WHERE status='pending'").Scan(&pending)
	if signed != 1 || active != 1 || pending != 1 {
		t.Fatalf("signed %d room %d tasks %d", signed, active, pending)
	}
}
func TestRestrictedResultInvisible(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "o")
	h.call("staff", "POST", "test-orders/"+id+"/result", `{"version":1,"result":{"value":"normal"}}`, "result")
	_, out := h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal(out)
	}
	h.call("staff", "POST", "test-orders/"+id+"/review", `{"version":2,"restricted":true}`, "review")
	_, out = h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal(out)
	}
}
func TestTransferSettledOnceAndRefundBound(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels','[{"id":"bank","enabled":true,"name":"Bank"}]','2026-10-06T08:00:00Z')`)
	id := h.create("transfer-reports", `{"patientId":"p","amountMinor":1000,"channelId":"bank","reference":"REF1","transferredAt":"2026-10-06T08:00:00Z"}`, "report")
	code, out := h.call("staff", "POST", "transfer-reports/"+id+"/verify", `{}`, "verify")
	if code != 200 {
		t.Fatal(out)
	}
	payment := out["data"].(map[string]any)["paymentId"].(string)
	code, _ = h.call("staff", "POST", "transfer-reports/"+id+"/verify", `{}`, "verify-again")
	if code != 409 {
		t.Fatalf("duplicate verify %d", code)
	}
	var n int
	h.db.QueryRow("SELECT COUNT(*) FROM payments").Scan(&n)
	if n != 1 {
		t.Fatal(n)
	}
	refund := h.create("refunds", `{"paymentId":"`+payment+`","amountMinor":800,"reason":"patient request"}`, "refund")
	code, out = h.call("staff", "POST", "refunds/"+refund+"/approve", `{"version":1}`, "approve")
	if code != 200 {
		t.Fatal(out)
	}
	code, _ = h.call("staff", "POST", "refunds", `{"paymentId":"`+payment+`","amountMinor":300,"reason":"another request"}`, "too-much")
	if code != 409 {
		t.Fatalf("excess refund %d", code)
	}
}
func TestAdministrationDiscrepancyAndIdempotency(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":1,"lowStock":1,"openHours":4}`, "prod")
	body := `{"patientId":"p","visitId":"v","productId":"` + product + `","quantity":1,"body":{"site":"left arm","doseAmount":0.5,"doseUnit":"ml"},"discrepancyReason":"outside supplied vaccine"}`
	code, out := h.call("staff", "POST", "vaccinations", body, "admin")
	if code != 200 {
		t.Fatal(out)
	}
	code, out = h.call("staff", "POST", "vaccinations", body, "admin")
	if code != 200 {
		t.Fatal(out)
	}
	var records, disc, movements int
	h.db.QueryRow("SELECT COUNT(*) FROM records").Scan(&records)
	h.db.QueryRow("SELECT COUNT(*) FROM stock_discrepancies WHERE status='unresolved'").Scan(&disc)
	h.db.QueryRow("SELECT COUNT(*) FROM stock_movements").Scan(&movements)
	if records != 1 || disc != 1 || movements != 0 {
		t.Fatalf("%d %d %d", records, disc, movements)
	}
}
