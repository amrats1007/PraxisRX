package clinic

import "testing"

func TestFinancialSummaryUsesCompleteConsistentLedgerAndExactGuardianIdentity(t *testing.T) {
	h := setup(t)
	for _, q := range []string{
		`INSERT INTO patients(id,name,created_at) VALUES('q','Canonical','2026-10-06T09:00:00Z')`,
		`UPDATE patients SET canonical_id='q' WHERE id='p'`,
		`INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('c','p','consult',1000,'s','2026-10-06T09:00:00Z'),('target','q','consult',500,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO charges(id,patient_id,description,amount_minor,original_id,actor_id,created_at) VALUES('adjust','p','adjust',-100,'c','s','2026-10-06T09:00:00Z')`,
		`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('pay','p','cash',1000,'s','2026-10-06T09:00:00Z')`,
		`INSERT INTO refunds(id,payment_id,amount_minor,reason,status,requested_by,created_at,executed_at) VALUES('refund','pay',200,'reason','executed','s','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('allocate','pay','c',500,'reason','s','2026-10-06T09:00:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, portal := range []string{"staff", "guardian"} {
		patient := "q"
		expectedCharges := float64(1400)
		expectedOutstanding := float64(900)
		expectedBalance := float64(600)
		if portal == "guardian" {
			patient = "p"
			expectedCharges = 900
			expectedOutstanding = 400
			expectedBalance = 100
		}
		code, out := h.call(portal, "GET", "financial-summary?patientId="+patient+"&limit=1", "", "")
		if code != 200 {
			t.Fatal(portal, code, out)
		}
		data := out["data"].(map[string]any)
		if data["chargesMinor"] != expectedCharges || data["receiptsMinor"] != float64(1000) || data["refundsMinor"] != float64(200) || data["accountBalanceMinor"] != expectedBalance || data["chargeOutstandingMinor"] != expectedOutstanding || data["unallocatedCreditMinor"] != float64(300) || data["asOf"] == nil {
			t.Fatal(portal, data)
		}
	}
	for _, path := range []string{"financial-summary?patientId=q", "financial-summary?patientId=missing"} {
		code, _, _ := pageCall(h, "guardian", path)
		if code != 404 {
			t.Fatal(path, code)
		}
	}
	code, _, _ := pageCall(h, "staff", "financial-summary")
	if code != 400 {
		t.Fatal(code)
	}
}
