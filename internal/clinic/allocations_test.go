package clinic

import (
	"testing"
)

func TestAllocationBoundsAndRefundReleasePreserveSignedLedger(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',1000,'s','2026-10-06T09:00:00Z'),('c2','p',NULL,'procedure',500,'s','2026-10-06T09:00:00Z')`, `INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-06T09:00:00Z')`, `INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('wrong','other','consultation',500,'s','2026-10-06T09:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	h.create("register/open", `{"openingMinor":0}`, "open")
	payment := h.create("payments/cash", `{"patientId":"p","visitId":"v","amountMinor":1200}`, "cash")
	code, out := h.call("staff", "GET", "payments/"+payment+"/allocations", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	if data["allocatedMinor"] != float64(1000) || data["unallocatedMinor"] != float64(200) {
		t.Fatal(data)
	}
	h.expect("staff", "payments/"+payment+"/allocations", `{"chargeId":"c2","amountMinor":201,"reason":"too much"}`, "overpayment", 409)
	h.expect("staff", "payments/"+payment+"/allocations", `{"chargeId":"wrong","amountMinor":100,"reason":"wrong child"}`, "wrongchild", 400)
	h.expect("staff", "payments/"+payment+"/allocations", `{"chargeId":"c2","amountMinor":200,"reason":"apply remaining credit"}`, "allocate", 200)
	h.expect("staff", "payments/"+payment+"/allocations", `{"chargeId":"c2","amountMinor":-201,"reason":"excess release"}`, "overrelease", 409)
	body := `{"chargeId":"c2","amountMinor":-200,"reason":"restore advance credit"}`
	h.expect("staff", "payments/"+payment+"/allocations", body, "release", 200)
	h.expect("staff", "payments/"+payment+"/allocations", body, "release", 200)
	refund := h.create("refunds", `{"paymentId":"`+payment+`","amountMinor":400,"reason":"partial reimbursement"}`, "refund")
	h.expect("staff", "refunds/"+refund+"/approve", `{"version":1}`, "approve", 200)
	h.expect("staff", "refunds/"+refund+"/execute", `{"version":2,"reference":"cash refund receipt"}`, "execute", 200)
	_, out = h.call("staff", "GET", "payments/"+payment+"/allocations", "", "")
	data = out["data"].(map[string]any)
	if data["netPaymentMinor"] != float64(800) || data["allocatedMinor"] != float64(800) || data["unallocatedMinor"] != float64(0) {
		t.Fatal(data)
	}
	var positive, negative int
	h.db.QueryRow("SELECT COUNT(*) FROM payment_allocations WHERE payment_id=? AND amount_minor>0", payment).Scan(&positive)
	h.db.QueryRow("SELECT COUNT(*) FROM payment_allocations WHERE payment_id=? AND amount_minor<0", payment).Scan(&negative)
	if positive != 2 || negative != 2 {
		t.Fatal("ledger facts modified or duplicated", positive, negative)
	}
	h.expect("staff", "charges/c/adjust", `{"amountMinor":-1000,"reason":"remove cancelled consultation charge"}`, "adjust", 200)
	_, out = h.call("staff", "GET", "payments/"+payment+"/allocations", "", "")
	data = out["data"].(map[string]any)
	if data["allocatedMinor"] != float64(0) || data["unallocatedMinor"] != float64(800) {
		t.Fatal(data)
	}
}
func TestSupersededUnreviewedResultsDoNotBlockCurrentReviewedOrder(t *testing.T) {
	h := setup(t)
	order := h.create("test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "order")
	h.expect("staff", "test-orders/"+order+"/result", `{"version":1,"result":{"value":4}}`, "first", 200)
	h.expect("staff", "test-orders/"+order+"/result", `{"version":2,"result":{"value":5},"reason":"correct lab transcription"}`, "second", 200)
	h.expect("staff", "test-orders/"+order+"/review", `{"version":3,"restricted":false}`, "review", 200)
	code, out := h.call("guardian", "GET", "test-orders?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal("superseded draft suppressed reviewed current result", code, out)
	}
	var result string
	h.db.QueryRow("SELECT id FROM records WHERE status='signed' AND kind='test_result'").Scan(&result)
	h.expect("staff", "records/"+result+"/amend", `{"version":2,"body":{"result":{"value":6}},"reason":"correction"}`, "bypass", 409)
}
