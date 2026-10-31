package clinic

import (
	"testing"
)

func TestOrderedTestMetadataCanBeCorrectedBeforeResult(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "create")
	h.expect("staff", "test-orders/"+id+"/update", `{"version":1,"name":"CBC and differential","category":"lab","instructions":"Morning draw"}`, "update", 200)
	h.expect("staff", "test-orders/"+id+"/result", `{"version":2,"result":{"value":3}}`, "result", 200)
	h.expect("staff", "test-orders/"+id+"/update", `{"version":3,"name":"Changed after result","category":"lab"}`, "late", 409)
}
func TestReportsRespectUTCDateBoundaryFractions(t *testing.T) {
	h := setup(t)
	h.db.Exec("INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('inside','p','transfer',100,'s','2026-10-05T21:00:00.000001Z'),('outside','p','transfer',900,'s','2026-10-06T21:00:00.000001Z')")
	code, out := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 || out["data"].(map[string]any)["receiptsMinor"] != float64(100) {
		t.Fatal(out)
	}
}
func TestGuardianRefundRequestAndChargeProjectionRequirePaymentBinding(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('c','p','consultation',1000,'s','2026-10-06T09:00:00Z')`)
	h.db.Exec(`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('pay','p','transfer',1000,'s','2026-10-06T09:00:00Z')`)
	code, out := h.call("guardian", "GET", "charges?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
	out = h.expect("guardian", "refunds", `{"paymentId":"pay","amountMinor":500,"reason":"Guardian request"}`, "refund", 200)
	id := out["data"].(map[string]any)["id"].(string)
	h.expect("guardian", "refunds/"+id+"/approve", `{"version":1}`, "approve", 404)
	code, out = h.call("guardian", "GET", "refunds?paymentId=pay", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
	h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'`)
	h.expect("guardian", "refunds", `{"paymentId":"pay","amountMinor":100,"reason":"Revoked"}`, "revoked", 404)
	code, _ = h.call("guardian", "GET", "refunds?paymentId=pay", "", "")
	if code != 404 {
		t.Fatal(code)
	}
}

func (h *harness) expect(portal, path, body, key string, status int) map[string]any {
	h.t.Helper()
	code, out := h.call(portal, "POST", path, body, key)
	if code != status {
		h.t.Fatalf("%s expected %d got %d: %v", path, status, code, out)
	}
	return out
}
func TestMergeTargetBindingDoesNotExposeOriginalPatient(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","kind":"note","body":{"text":"original"}}`, "r")
	h.savedRecord(id)
	h.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('target','Canonical','2026-10-06T08:00:00Z')")
	h.db.Exec("UPDATE patients SET canonical_id='target' WHERE id='p'")
	h.db.Exec("UPDATE bindings SET patient_id='target' WHERE id='b'")
	_, out := h.call("guardian", "GET", "records?patientId=target", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("source identity broadened", out)
	}
	_, out = h.call("staff", "GET", "records?patientId=target", "", "")
	if len(out["data"].([]any)) != 1 {
		t.Fatal("staff canonical timeline lost", out)
	}
}
func TestSavedResultAndRecordRestrictionStayAligned(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "o")
	h.expect("staff", "test-orders/"+id+"/result", `{"version":1,"result":{"value":3}}`, "result", 200)
	code, out := h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(out)
	}
	var record string
	if err := h.db.QueryRow("SELECT id FROM records WHERE kind='test_result'").Scan(&record); err != nil {
		t.Fatal(err)
	}
	h.legacyPrivateRecord(record, "confidential")
	_, out = h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("order leaked restricted clinical result", out)
	}
}
func TestCashRegisterRefundLifecycleAndNetReport(t *testing.T) {
	h := setup(t)
	h.expect("staff", "payments/cash", `{"patientId":"p","amountMinor":1000}`, "closed", 409)
	register := h.create("register/open", `{"openingMinor":500}`, "open")
	payment := h.create("payments/cash", `{"patientId":"p","amountMinor":1000}`, "cash")
	refund := h.create("refunds", `{"paymentId":"`+payment+`","amountMinor":300,"reason":"partial refund"}`, "request")
	h.expect("staff", "refunds/"+refund+"/execute", `{"version":1,"reference":"receipt"}`, "execute-too-early", 409)
	h.expect("staff", "refunds/"+refund+"/approve", `{"version":1}`, "approve", 200)
	h.expect("staff", "refunds/"+refund+"/execute", `{"version":2,"reference":"receipt"}`, "execute", 200)
	h.expect("staff", "register/"+register+"/close", `{"countedMinor":1000}`, "close-no-reason", 400)
	out := h.expect("staff", "register/"+register+"/close", `{"countedMinor":1100,"reason":"counted shortage"}`, "close", 200)
	data := out["data"].(map[string]any)
	if data["expectedMinor"] != float64(1200) || data["discrepancyMinor"] != float64(-100) {
		t.Fatal(out)
	}
	code, out := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 || out["data"].(map[string]any)["netMinor"] != float64(700) {
		t.Fatal(out)
	}
}
func TestChatMembershipRevocationAndExplicitClinicalSave(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	thread := h.create("chat", `{"title":"Parent discussion","patientId":"p","guardianId":"g","memberIds":[]}`, "thread")
	out := h.expect("guardian", "chat/"+thread+"/messages", `{"body":"Parent reports fever"}`, "msg", 200)
	message := out["data"].(map[string]any)["id"].(string)
	var records int
	h.db.QueryRow("SELECT COUNT(*) FROM records").Scan(&records)
	if records != 0 {
		t.Fatal("chat silently became clinical")
	}
	record := h.create("chat/"+thread+"/save-clinical", `{"messageId":"`+message+`","kind":"parent_report","visitId":"v"}`, "save")
	var status, body string
	h.db.QueryRow("SELECT status,body FROM records WHERE id=?", record).Scan(&status, &body)
	if status != "saved" {
		t.Fatal(status)
	}
	h.db.Exec("UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'")
	h.expect("guardian", "chat/"+thread+"/messages", `{"body":"blocked"}`, "blocked", 404)
	code, _ := h.call("guardian", "GET", "chat/"+thread+"/messages", "", "")
	if code != 404 {
		t.Fatal(code)
	}
	_, out = h.call("guardian", "GET", "chat", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal(out)
	}
}
