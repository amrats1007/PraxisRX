package clinic

import "testing"

func TestRetiredTransferReportRoutesAreAbsent(t *testing.T) {
	h := setup(t)
	for _, portal := range []string{"staff", "guardian"} {
		for _, method := range []string{"GET", "POST"} {
			code, out := h.call(portal, method, "transfer-reports", `{}`, "retired")
			if code != 404 {
				t.Errorf("%s %s transfer-reports = %d %v, want 404", portal, method, code, out)
			}
		}
	}
	for _, action := range []string{"verify", "reject"} {
		code, out := h.call("staff", "POST", "transfer-reports/retired/"+action, `{}`, "retired-"+action)
		if code != 404 {
			t.Errorf("transfer %s = %d %v, want 404", action, code, out)
		}
	}
	var commands int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&commands); err != nil || commands != 0 {
		t.Fatalf("retired routes wrote commands: %d, %v", commands, err)
	}
}

func TestConfirmedHistoricalTransferRemainsReadableAndRefundable(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO payments(id,patient_id,method,amount_minor,reference,actor_id,created_at) VALUES('historical-transfer','p','transfer',1000,'old receipt','s','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	for _, portal := range []string{"staff", "guardian"} {
		code, out := h.call(portal, "GET", "payments?patientId=p", "", "")
		if code != 200 {
			t.Fatal(portal, code, out)
		}
		payments := out["data"].([]any)
		if len(payments) != 1 || payments[0].(map[string]any)["method"] != "transfer" {
			t.Fatal(portal, out)
		}
	}
	// The retired configuration cannot change the existing default approval workflow.
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('refundPolicy','invalid retired value','now')`); err != nil {
		t.Fatal(err)
	}
	refund := h.create("refunds", `{"paymentId":"historical-transfer","amountMinor":800,"reason":"patient request"}`, "refund")
	h.expect("staff", "refunds/"+refund+"/approve", `{"version":1}`, "approve", 200)
	h.expect("staff", "refunds/"+refund+"/execute", `{"version":2,"reference":"historical reimbursement"}`, "execute", 200)
	h.expect("staff", "refunds", `{"paymentId":"historical-transfer","amountMinor":300,"reason":"excess"}`, "too-much", 409)
}
