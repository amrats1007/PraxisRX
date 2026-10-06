package clinic

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func (h *harness) actorCall(perms []string, path, body, key string) (int, map[string]any) {
	h.t.Helper()
	r := httptest.NewRequest("POST", "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: perms}))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}
func TestChargeAdjustmentsAppendAndCannotOverReverse(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',1000,'s','2026-10-06T09:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	body := `{"amountMinor":-700,"reason":"Cancelled attendance adjustment"}`
	code, out := h.actorCall([]string{"payments.record"}, "charges/c/adjust", body, "adjust")
	if code != 200 {
		t.Fatal(code, out)
	}
	adjustment := out["data"].(map[string]any)
	if adjustment["originalId"] != "c" || adjustment["amountMinor"] != float64(-700) {
		t.Fatal(out)
	}
	code, out = h.actorCall([]string{"payments.record"}, "charges/c/adjust", body, "adjust")
	if code != 200 {
		t.Fatal(code, out)
	}
	h.expect("staff", "charges/c/adjust", `{"amountMinor":-301,"reason":"excess"}`, "excess", 409)
	h.expect("staff", "charges/c/adjust", `{"amountMinor":-300,"reason":"remaining reversal"}`, "remaining", 200)
	h.expect("staff", "charges/"+adjustment["id"].(string)+"/adjust", `{"amountMinor":100,"reason":"Nested adjustment"}`, "nested", 409)
	var original, total, rows int
	h.db.QueryRow("SELECT amount_minor FROM charges WHERE id='c'").Scan(&original)
	h.db.QueryRow("SELECT SUM(amount_minor),COUNT(*) FROM charges").Scan(&total, &rows)
	if original != 1000 || total != 0 || rows != 3 {
		t.Fatal(original, total, rows)
	}
}
func TestSecretaryResultRevisionsRemainImmutableAndRequireFreshReview(t *testing.T) {
	h := setup(t)
	order := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "order")
	code, out := h.actorCall([]string{"results.capture"}, "test-orders/"+order+"/result", `{"version":1,"result":{"value":4}}`, "capture")
	if code != 200 {
		t.Fatal(code, out)
	}
	h.expect("staff", "test-orders/"+order+"/review", `{"version":2,"restricted":false}`, "review", 200)
	_, out = h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 1 {
		t.Fatal(out)
	}
	code, out = h.actorCall([]string{"results.capture"}, "test-orders/"+order+"/result", `{"version":3,"result":{"value":5},"reason":"Lab issued corrected result"}`, "corrected")
	if code != 200 {
		t.Fatal(code, out)
	}
	_, out = h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("unreviewed corrected result leaked", out)
	}
	_, out = h.call("guardian", "GET", "records?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("unreviewed revision records leaked", out)
	}
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM records WHERE kind='test_result'").Scan(&count)
	if count != 2 {
		t.Fatal(count)
	}
	var originalValue int
	h.db.QueryRow("SELECT json_extract(body,'$.result.value') FROM records WHERE source_id IS NULL AND kind='test_result'").Scan(&originalValue)
	if originalValue != 4 {
		t.Fatal("original result overwritten", originalValue)
	}
	h.expect("staff", "test-orders/"+order+"/review", `{"version":4,"restricted":false}`, "review2", 200)
	_, out = h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if out["data"].([]any)[0].(map[string]any)["result"].(map[string]any)["value"] != float64(5) {
		t.Fatal(out)
	}
	code, _ = h.actorCall([]string{"results.capture"}, "test-orders/"+order+"/review", `{"version":5,"restricted":false}`, "secretary-review")
	if code != 403 {
		t.Fatal(code)
	}
}

func TestSecretaryCanReadOrderWithoutGeneralClinicalRead(t *testing.T) {
	h := setup(t)
	h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "order")
	r := httptest.NewRequest("GET", "/api/v1/staff/test-orders?patientId=p", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"results.capture"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	r = httptest.NewRequest("GET", "/api/v1/staff/records?patientId=p", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"results.capture"}}))
	w = httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("general clinical read broadened", w.Code)
	}
}
func TestAssistantVaccineFulfillmentUsesSignedDoctorOrderAndEnteredDose(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":4}`, "product")
	receipt := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"L","expiresAt":"2026-10-08T00:00:00Z","containers":1}`, "receive", 200)
	container := receipt["data"].(map[string]any)["containerIds"].([]any)[0].(string)
	sourceBody := `{"postTask":{"kind":"vaccine","title":"Give vaccine","productId":"` + product + `","quantity":1,"doseAmount":0.5,"doseUnit":"ml"}}`
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('order','p','v','vaccine_plan',?,'signed','s','2026-10-06T09:00:00Z','s','2026-10-06T09:00:00Z')`, sourceBody); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:55:00Z','s','2026-10-06T09:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	taskBody := `{"productId":"` + product + `","quantity":1,"doseAmount":0.5,"doseUnit":"ml"}`
	if _, err := h.db.Exec(`INSERT INTO tasks(id,patient_id,visit_id,record_id,title,kind,body,created_at) VALUES('task','p','v','order','Give vaccine','vaccine',?,'2026-10-06T09:00:00Z')`, taskBody); err != nil {
		t.Fatal(err)
	}
	perms := []string{"tasks.manage", "stock.manage", "vaccinations.administer"}
	code, out := h.actorCall(perms, "tasks/task/complete", `{"version":1,"status":"completed","containerId":"`+container+`","result":{"doseAmount":0.6,"doseUnit":"ml","site":"arm"}}`, "wrong-dose")
	if code != 409 {
		t.Fatal(code, out)
	}
	code, out = h.actorCall(perms, "tasks/task/complete", `{"version":1,"status":"completed","containerId":"`+container+`","result":{"doseAmount":0.5,"doseUnit":"ml","site":"arm"}}`, "complete")
	if code != 200 {
		t.Fatal(code, out)
	}
	var balance, admin int
	h.db.QueryRow("SELECT SUM(quantity) FROM stock_movements WHERE container_id=?", container).Scan(&balance)
	h.db.QueryRow("SELECT COUNT(*) FROM records WHERE kind='vaccination' AND json_extract(body,'$.doctorOrderId')='order' AND json_extract(body,'$.doseAmount')=0.5").Scan(&admin)
	if balance != 4 || admin != 1 {
		t.Fatal(balance, admin)
	}
	code, _ = h.actorCall(perms, "vaccinations", `{"patientId":"p","productId":"`+product+`","quantity":1,"body":{"site":"arm"},"discrepancyReason":"external"}`, "direct")
	if code != 403 {
		t.Fatal("assistant bypassed doctor order", code)
	}
}

func TestStaffCanonicalHistoryIncludesSourceOrdersAndChargesWithoutGuardianUnion(t *testing.T) {
	h := setup(t)
	h.create("test-orders", `{"patientId":"p","name":"Source lab","category":"lab"}`, "order")
	h.db.Exec(`INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('c','p','consultation',1000,'s','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('target','Canonical','2026-10-06T09:00:00Z')`)
	h.db.Exec(`UPDATE patients SET canonical_id='target' WHERE id='p'`)
	h.db.Exec(`UPDATE bindings SET patient_id='target' WHERE id='b'`)
	for _, path := range []string{"test-orders?patientId=target", "charges?patientId=target"} {
		code, out := h.call("staff", "GET", path, "", "")
		if code != 200 || len(out["data"].([]any)) != 1 {
			t.Fatal(path, code, out)
		}
		code, out = h.call("guardian", "GET", path, "", "")
		if code != 200 || len(out["data"].([]any)) != 0 {
			t.Fatal("guardian merge access broadened", path, code, out)
		}
	}
}

func TestStaffCanonicalPaymentsAndRefundsRemainOriginalIdentity(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('target','Canonical','2026-10-06T09:00:00Z'),('unrelated','Other child','2026-10-06T09:00:00Z')`)
	h.db.Exec(`UPDATE patients SET canonical_id='target' WHERE id='p'`)
	h.db.Exec(`UPDATE bindings SET patient_id='target' WHERE id='b'`)
	h.db.Exec(`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('pay','p','transfer',1000,'s','2026-10-06T09:00:00Z'),('otherpay','unrelated','transfer',500,'s','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO refunds(id,payment_id,amount_minor,reason,status,requested_by,created_at) VALUES('ref','pay',100,'request','requested','s','2026-10-06T09:00:00Z'),('otherref','otherpay',100,'other request','requested','s','2026-10-06T09:00:00Z')`)
	for _, path := range []string{"payments?patientId=target", "refunds?patientId=target"} {
		code, out := h.call("staff", "GET", path, "", "")
		if code != 200 || len(out["data"].([]any)) != 1 {
			t.Fatal(path, code, out)
		}
	}
	_, out := h.call("guardian", "GET", "payments?patientId=target", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("guardian paymentunion", out)
	}
	code, _ := h.call("guardian", "GET", "refunds?paymentId=pay", "", "")
	if code != 404 {
		t.Fatal("guardian sourcepayment refund access", code)
	}
}
