package clinic

import (
	"testing"
	"time"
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
func TestFirstAdministrationStartsContainerOpenWindow(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":4}`, "product")
	receipt := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"LOT1","expiresAt":"2026-10-08T00:00:00Z","containers":1}`, "receive", 200)
	container := receipt["data"].(map[string]any)["containerIds"].([]any)[0].(string)
	body := `{"patientId":"p","productId":"` + product + `","containerId":"` + container + `","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`
	h.expect("staff", "vaccinations", body, "first", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 14, 0, 0, 0, time.UTC) }
	h.expect("staff", "vaccinations", body, "second", 409)
}

func TestStockMovementLedgerIsFilterable(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":4}`, "product")
	h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"LOT1","expiresAt":"2026-10-08T00:00:00Z","containers":1}`, "receive", 200)
	code, out := h.call("staff", "GET", "stock/movements?productId="+product, "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
	movement := out["data"].([]any)[0].(map[string]any)
	if movement["kind"] != "receipt" || movement["quantity"] != float64(5) {
		t.Fatal(movement)
	}
	code, out = h.call("staff", "GET", "stock/movements?productId=unknown", "", "")
	if code != 200 || len(out["data"].([]any)) != 0 {
		t.Fatal(code, out)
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

func TestStockNearExpiryUsesActualBalanceAndConfiguredWindow(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":4}`, "product")
	h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"SOON","expiresAt":"2026-10-08T09:00:00Z","containers":1}`, "receive", 200)
	code, out := h.call("staff", "GET", "stock", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	if data["nearExpiryDays"] != float64(30) || data["lots"].([]any)[0].(map[string]any)["nearExpiry"] != true || data["containers"].([]any)[0].(map[string]any)["nearExpiry"] != true {
		t.Fatal(data)
	}
	h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('stock','{"nearExpiryDays":1}','2026-10-06T09:00:00Z')`)
	_, out = h.call("staff", "GET", "stock", "", "")
	data = out["data"].(map[string]any)
	if data["containers"].([]any)[0].(map[string]any)["nearExpiry"] != false {
		t.Fatal(data)
	}
	h.db.Exec(`UPDATE settings SET value='{"nearExpiryDays":3}' WHERE key='stock'`)
	_, out = h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	alerts := out["data"].(map[string]any)["stockAlerts"].([]any)
	found := false
	for _, a := range alerts {
		if a.(map[string]any)["kind"] == "near_expiry" {
			found = true
		}
	}
	if !found {
		t.Fatal(out)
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
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign", 200)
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
func TestReviewedResultAndRecordRestrictionStayAligned(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "o")
	h.expect("staff", "test-orders/"+id+"/result", `{"version":1,"result":{"value":3}}`, "result", 200)
	h.expect("staff", "test-orders/"+id+"/review", `{"version":2,"restricted":false}`, "review", 200)
	code, out := h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(out)
	}
	var record string
	if err := h.db.QueryRow("SELECT id FROM records WHERE kind='test_result'").Scan(&record); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "records/"+record+"/restrict", `{"version":2,"restricted":true,"reason":"confidential"}`, "restrict", 200)
	_, out = h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if len(out["data"].([]any)) != 0 {
		t.Fatal("order leaked restricted clinical result", out)
	}
}
func TestStockLedgerQuarantineExpiryAndReconciliation(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":2,"openHours":4}`, "product")
	receipt := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"LOT1","expiresAt":"2026-10-08T00:00:00Z","containers":1}`, "receive", 200)
	container := receipt["data"].(map[string]any)["containerIds"].([]any)[0].(string)
	h.expect("staff", "stock/containers/"+container+"/open", `{"version":1}`, "open", 200)
	body := `{"patientId":"p","productId":"` + product + `","containerId":"` + container + `","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`
	h.expect("staff", "vaccinations", body, "admin", 200)
	h.expect("staff", "vaccinations", body, "admin", 200)
	var balance int
	h.db.QueryRow("SELECT SUM(quantity) FROM stock_movements WHERE container_id=?", container).Scan(&balance)
	if balance != 4 {
		t.Fatal(balance)
	}
	h.expect("staff", "stock/containers/"+container+"/quarantine", `{"version":3,"reason":"temperature excursion"}`, "quarantine", 200)
	h.expect("staff", "vaccinations", body, "blocked", 409)
	withReason := `{"patientId":"p","productId":"` + product + `","containerId":"` + container + `","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"},"discrepancyReason":"actual event reconciliation"}`
	out := h.expect("staff", "vaccinations", withReason, "actual", 200)
	disc := out["data"].(map[string]any)["discrepancyId"].(string)
	h.expect("staff", "stock/containers/"+container+"/release", `{"version":4,"reason":"investigated"}`, "release", 200)
	h.expect("staff", "stock/discrepancies/"+disc+"/resolve", `{"containerId":"`+container+`","reason":"verified ledger"}`, "resolve", 200)
	h.expect("staff", "stock/discrepancies/"+disc+"/resolve", `{"containerId":"`+container+`","reason":"verified ledger"}`, "resolve2", 409)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 14, 0, 0, 0, time.UTC) }
	h.expect("staff", "vaccinations", body, "expired", 409)
	_, out = h.call("staff", "GET", "stock", "", "")
	containers := out["data"].(map[string]any)["containers"].([]any)
	if containers[0].(map[string]any)["expired"] != true {
		t.Fatal(out)
	}
	h.db.QueryRow("SELECT SUM(quantity) FROM stock_movements WHERE container_id=?", container).Scan(&balance)
	if balance != 3 {
		t.Fatal(balance)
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
	if status != "draft" {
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
