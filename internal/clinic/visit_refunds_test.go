package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func visitRefundFixture(t *testing.T) *harness {
	h := setup(t)
	for _, q := range []string{
		`UPDATE users SET permissions='["*"]' WHERE id='s'`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('fee','p','v','consultation',10000,'s','now')`,
		`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,reference,actor_id,created_at) VALUES('first','p','v','transfer',6000,'first receipt','s','2026-10-06T08:00:00Z'),('second','p','v','cash',4000,'second receipt','s','2026-10-06T08:01:00Z'),('unrelated','p',NULL,'cash',90000,'family credit','s','2026-10-06T08:02:00Z')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('a','first','fee',6000,'paid','s','now'),('b','second','fee',4000,'paid','s','now')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	return h
}

func TestVisitRefundFullSplitsActualPaidFeeAtomicallyAndReplays(t *testing.T) {
	h := visitRefundFixture(t)
	code, out := h.call("staff", "GET", "visits/v/refund-options", "", "")
	if code != 200 || out["data"].(map[string]any)["refundableMinor"] != float64(10000) {
		t.Fatalf("options %d %v", code, out)
	}
	body := `{"kind":"full","amountMinor":10000,"reason":"Visit cancelled"}`
	code, out = h.call("staff", "POST", "visits/v/refund-requests", body, "full-visit-refund")
	if code != 200 {
		t.Fatalf("request %d %v", code, out)
	}
	group := out["data"].(map[string]any)
	if group["amountMinor"] != float64(10000) || len(group["requests"].([]any)) != 2 {
		t.Fatal(group)
	}
	_, replay := h.call("staff", "POST", "visits/v/refund-requests", body, "full-visit-refund")
	if core.JSON(out) != core.JSON(replay) {
		t.Fatalf("idempotency changed %v %v", out, replay)
	}
	var count, amount int
	if err := h.db.QueryRow("SELECT COUNT(*),SUM(amount_minor) FROM refunds WHERE status='requested' AND visit_id='v' AND request_group_id=?", group["id"]).Scan(&count, &amount); err != nil || count != 2 || amount != 10000 {
		t.Fatal(count, amount, err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM refunds WHERE payment_id='unrelated'").Scan(&count); err != nil || count != 0 {
		t.Fatal("family credit included", count, err)
	}
	code, recovery := h.call("staff", "GET", "visits/v/refund-requests?requestGroupId="+group["id"].(string), "", "")
	if code != 200 || len(recovery["data"].([]any)) != 1 || recovery["data"].([]any)[0].(map[string]any)["id"] != group["id"] {
		t.Fatal(code, recovery)
	}
	code, out = h.call("staff", "POST", "visits/v/refund-requests", body, "second-full-refund")
	if code != 409 {
		t.Fatalf("reserved funds requested twice: %d %v", code, out)
	}
}

func TestVisitRefundPartialLimitsAndPendingApprovedExecutedCapacity(t *testing.T) {
	h := visitRefundFixture(t)
	for _, tc := range []struct {
		body   string
		status int
	}{
		{`{"kind":"partial","amountMinor":0,"reason":"invalid"}`, 400},
		{`{"kind":"partial","amountMinor":10001,"reason":"too much"}`, 409},
		{`{"kind":"partial","amountMinor":1000,"reason":""}`, 400},
		{`{"kind":"other","reason":"invalid"}`, 400},
		{`{"kind":"full","amountMinor":0,"reason":"invalid"}`, 400},
		{`{"kind":"full","amountMinor":1,"reason":"changed full amount"}`, 409},
	} {
		code, out := h.call("staff", "POST", "visits/v/refund-requests", tc.body, "invalid-"+tc.body)
		if code != tc.status {
			t.Fatalf("%s: %d %v", tc.body, code, out)
		}
	}
	if _, err := h.db.Exec(`INSERT INTO refunds(id,payment_id,visit_id,request_group_id,amount_minor,reason,status,requested_by,created_at) VALUES('pending','first','v','pending',1000,'previous','requested','s','now'),('approved','first','v','approved',1000,'previous','approved','s','now'),('executed','first','v','executed',1000,'previous','executed','s','now')`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('executed-release','first','fee',-1000,'previous refund','s','now')`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "visits/v/refund-options", "", "")
	if code != 200 || out["data"].(map[string]any)["refundableMinor"] != float64(7000) {
		t.Fatalf("existing refunds ignored: %d %v", code, out)
	}
	code, out = h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"partial","amountMinor":3500,"reason":"Partial visit refund"}`, "partial")
	if code != 200 || out["data"].(map[string]any)["amountMinor"] != float64(3500) {
		t.Fatal(code, out)
	}
	requests := out["data"].(map[string]any)["requests"].([]any)
	if len(requests) != 2 || requests[0].(map[string]any)["amountMinor"] != float64(3000) || requests[1].(map[string]any)["amountMinor"] != float64(500) {
		t.Fatal(requests)
	}
}

func TestVisitRefundUnpaidFeeAndUnrelatedCreditNeverBecomeRefundable(t *testing.T) {
	h := visitRefundFixture(t)
	if _, err := h.db.Exec("DELETE FROM payment_allocations; DELETE FROM payments WHERE id<>'unrelated'"); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) VALUES('unallocated-direct','p','v','transfer',15000,'s','now')`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "visits/v/refund-options", "", "")
	if code != 200 || out["data"].(map[string]any)["feeMinor"] != float64(10000) || out["data"].(map[string]any)["refundableMinor"] != float64(0) {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"full","amountMinor":10000,"reason":"No payment"}`, "unpaid")
	if code != 409 {
		t.Fatal(code, out)
	}
}

func TestVisitRefundOverpaymentDoesNotRefillRefundedConsultationFee(t *testing.T) {
	h := visitRefundFixture(t)
	if _, err := h.db.Exec("UPDATE payments SET amount_minor=16000 WHERE id='first'"); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"partial","amountMinor":4000,"reason":"Partial fee refund"}`, "overpaid-partial")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["requests"].([]any)[0].(map[string]any)["id"].(string)
	code, out = h.call("staff", "POST", "refunds/"+id+"/approve", `{"version":1}`, "overpaid-approve")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "refunds/"+id+"/execute", `{"version":2,"reference":"bank return"}`, "overpaid-execute")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "GET", "visits/v/refund-options", "", "")
	if code != 200 || out["data"].(map[string]any)["refundableMinor"] != float64(6000) {
		t.Fatalf("unallocated overpayment refilled the refunded fee: %d %v", code, out)
	}
	code, out = h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"full","amountMinor":10000,"reason":"Cannot refund fee again"}`, "overpaid-excess")
	if code != 409 {
		t.Fatal(code, out)
	}
}

func TestScopedVisitRefundExecutionPreservesOtherVisitAndHeldAdvance(t *testing.T) {
	h := visitRefundFixture(t)
	for _, q := range []string{
		`DELETE FROM payment_allocations; DELETE FROM payments`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('other','p','consultation','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',2,'{}','now')`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('other-fee','p','other','consultation',6000,'s','now')`,
		`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('shared','p','transfer',15000,'s','now')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('this-paid','shared','fee',4000,'paid','s','2026-10-06T08:00:00Z'),('other-paid','shared','other-fee',6000,'paid','s','2026-10-06T09:00:00Z')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('future','p','2026-10-07T08:00:00Z','2026-10-07T08:20:00Z','consultation','normal','staff',5000,'s','now')`,
		`INSERT INTO appointment_advances(id,appointment_id,payment_id,amount_minor,state,reason,actor_id,created_at,updated_at) VALUES('held','future','shared',5000,'held','future booking','s','now','now')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"full","amountMinor":4000,"reason":"Current visit refund"}`, "scope")
	if code != 200 || out["data"].(map[string]any)["amountMinor"] != float64(4000) {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["requests"].([]any)[0].(map[string]any)["id"].(string)
	code, out = h.call("staff", "POST", "refunds/"+id+"/approve", `{"version":1}`, "approve-scope")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "refunds/"+id+"/execute", `{"version":2,"reference":"transferred"}`, "execute-scope")
	if code != 200 {
		t.Fatal(code, out)
	}
	var current, other, held int64
	if err := h.db.QueryRow("SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations WHERE charge_id='fee'").Scan(&current); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations WHERE charge_id='other-fee'").Scan(&other); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT amount_minor FROM appointment_advances WHERE id='held' AND state='held'").Scan(&held); err != nil {
		t.Fatal(err)
	}
	if current != 0 || other != 6000 || held != 5000 {
		t.Fatal("other anchors changed", current, other, held)
	}
}

func TestVisitRefundRoutesRequireRefundRequestPermission(t *testing.T) {
	h := visitRefundFixture(t)
	for _, path := range []string{"refund-options", "refund-requests"} {
		for _, method := range []string{"GET", "POST"} {
			if method == "POST" && path == "refund-options" {
				continue
			}
			r := httptest.NewRequest(method, "/api/v1/staff/visits/v/"+path, strings.NewReader(`{"kind":"full","reason":"test"}`))
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.read"}}))
			w := httptest.NewRecorder()
			h.mux.ServeHTTP(w, r)
			if w.Code != 403 {
				t.Fatal(method, path, w.Code)
			}
		}
	}
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM refunds").Scan(&count)
	if count != 0 {
		t.Fatal("read or forbidden call mutated refunds", count)
	}
}

func TestVisitRefundRequestRollsBackAllRowsAndRechecksReplayAuthority(t *testing.T) {
	h := visitRefundFixture(t)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_second_refund BEFORE INSERT ON refunds WHEN NEW.payment_id='second' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`); err != nil {
		t.Fatal(err)
	}
	body := `{"kind":"full","amountMinor":10000,"reason":"Atomic refund"}`
	code, out := h.call("staff", "POST", "visits/v/refund-requests", body, "atomic")
	if code == 200 {
		t.Fatal("partial transaction accepted", out)
	}
	for _, table := range []string{"refunds", "commands", "audit", "outbox"} {
		var count int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
			t.Fatal("partial write", table, count, err)
		}
	}
	if _, err := h.db.Exec("DROP TRIGGER fail_second_refund"); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "POST", "visits/v/refund-requests", body, "atomic")
	if code != 200 {
		t.Fatal(code, out)
	}
	if _, err := h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "POST", "visits/v/refund-requests", body, "atomic")
	if code != 403 {
		t.Fatal("revoked replay accepted", code, out)
	}
}

func TestVisitRefundMissingOriginalVisitReturnsNotFound(t *testing.T) {
	h := visitRefundFixture(t)
	for _, tc := range []struct{ method, path, body string }{{"GET", "refund-options", ""}, {"GET", "refund-requests", ""}, {"POST", "refund-requests", `{"kind":"full","amountMinor":10000,"reason":"Missing visit"}`}} {
		code, out := h.call("staff", tc.method, "visits/missing/"+tc.path, tc.body, "missing-"+tc.method)
		if code != 404 {
			t.Fatal(tc.method, tc.path, code, out)
		}
	}
}

func TestScopedVisitRefundDoesNotConsumeOtherVisitAfterLegacyRefund(t *testing.T) {
	h := visitRefundFixture(t)
	for _, q := range []string{
		`DELETE FROM payment_allocations; DELETE FROM payments`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('other','p','consultation','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',2,'{}','now')`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('other-fee','p','other','consultation',6000,'s','now')`,
		`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('shared','p','transfer',10000,'s','now')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('other-paid','shared','other-fee',6000,'paid','s','2026-10-06T08:00:00Z'),('this-paid','shared','fee',4000,'paid','s','2026-10-06T09:00:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"full","amountMinor":4000,"reason":"Scoped visit request"}`, "scoped-before-legacy")
	if code != 200 {
		t.Fatal(code, out)
	}
	scoped := out["data"].(map[string]any)["requests"].([]any)[0].(map[string]any)["id"].(string)
	legacy := h.create("refunds", `{"paymentId":"shared","amountMinor":6000,"reason":"Legacy receipt refund"}`, "legacy-after-scoped")
	code, out = h.call("staff", "POST", "refunds/"+legacy+"/approve", `{"version":1}`, "legacy-approve")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "refunds/"+legacy+"/execute", `{"version":2,"reference":"legacy bank return"}`, "legacy-execute")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "refunds/"+scoped+"/approve", `{"version":1}`, "scoped-approve")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "refunds/"+scoped+"/execute", `{"version":2,"reference":"must not use other visit"}`, "scoped-execute-blocked")
	if code != 409 {
		t.Fatal("scoped request used another visit", code, out)
	}
	var other int64
	var status string
	if err := h.db.QueryRow("SELECT SUM(amount_minor) FROM payment_allocations WHERE charge_id='other-fee'").Scan(&other); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT status FROM refunds WHERE id=?", scoped).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if other != 4000 || status != "approved" {
		t.Fatal("failed scoped execution changed another anchor", other, status)
	}
}
