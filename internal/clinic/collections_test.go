package clinic

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func collectionData(t *testing.T, h *harness, query string) map[string]any {
	t.Helper()
	code, out := h.call("staff", "GET", "reports/collections?"+query, "", "")
	if code != 200 {
		t.Fatalf("collections %d: %v", code, out)
	}
	return out["data"].(map[string]any)
}

func TestCollectionsRegistrationSnapshotAndNoDoubleCount(t *testing.T) {
	h := receptionRefundFixture(t, "post_consultation", "cash")
	for _, q := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('future','p','','','review','normal','staff',15000,'s','2026-10-06T08:00:00Z'),('second','p','','','review','normal','staff',15000,'s','2026-10-06T08:00:00Z')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v2','p','second','review','normal','','2026-10-06T10:00:00Z',2,'[]','2026-10-06T10:00:00Z')`,
		`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('second','later','')`,
		`INSERT INTO reception_refunds(id,scope_id,appointment_id,visit_id,patient_id,fee_minor,payment_mode,kind,amount_minor,reason,actor_id,created_at) VALUES('rr','booking','booking','v','p',10000,'cash','partial',3000,'return part','s','2026-10-06T11:00:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	out := collectionData(t, h, "from=2026-10-06&to=2026-10-06")
	summary := out["summary"].(map[string]any)
	for key, want := range map[string]float64{"visitCount": 2, "patientCount": 1, "feeMinor": 25000, "paidMinor": 10000, "unpaidMinor": 15000, "refundedMinor": 3000, "netMinor": 7000} {
		if summary[key] != want {
			t.Fatalf("%s: %v != %v", key, summary[key], want)
		}
	}
	if len(out["visits"].([]any)) != 2 || len(out["refunds"].([]any)) != 1 {
		t.Fatal(out)
	}
	var payments int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM payments").Scan(&payments); err != nil || payments != 0 {
		t.Fatal("reading report fabricated payments", payments, err)
	}
	filtered := collectionData(t, h, "from=2026-10-06&to=2026-10-06&payment=unpaid&type=review")
	if filtered["summary"].(map[string]any)["visitCount"] != float64(1) {
		t.Fatal(filtered)
	}
}

func TestCollectionsLedgerRefundDedupAndMovementDates(t *testing.T) {
	h := receptionRefundFixture(t, "post_consultation", "cash")
	for _, q := range []string{
		`DELETE FROM appointment_payment_choices`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',10000,'s','2026-10-06T08:00:00Z')`,
		`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) VALUES('pay','p','v','cash',8000,'s','2026-10-05T08:00:00Z')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('a1','pay','c',8000,'paid','s','2026-10-05T08:00:00Z'),('a2','pay','c',-3000,'refund','s','2026-10-06T10:00:00Z')`,
		`INSERT INTO reception_refunds(id,scope_id,appointment_id,visit_id,patient_id,fee_minor,payment_mode,kind,amount_minor,ledger_minor,reason,actor_id,created_at) VALUES('group','booking','booking','v','p',10000,'cash','partial',3000,3000,'return','s','2026-10-06T10:00:00Z')`,
		`INSERT INTO refunds(id,payment_id,visit_id,request_group_id,amount_minor,reason,status,requested_by,executed_by,executed_at,created_at) VALUES('r','pay','v','group',3000,'return','executed','s','s','2026-10-06T10:00:00Z','2026-10-06T10:00:00Z'),('pending','pay','v',NULL,1000,'pending','requested','s',NULL,NULL,'2026-10-06T10:00:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	out := collectionData(t, h, "from=2026-10-06&to=2026-10-06")
	summary := out["summary"].(map[string]any)
	for k, w := range map[string]float64{"paidMinor": 8000, "refundedMinor": 3000, "unpaidMinor": 2000, "netMinor": 5000} {
		if summary[k] != w {
			t.Fatal(k, summary)
		}
	}
	if len(out["refunds"].([]any)) != 1 || len(out["movements"].([]any)) != 1 {
		t.Fatal("duplicate refund or receipt outside period", out)
	}
	if out["movementSummary"].(map[string]any)["netMinor"] != float64(-3000) {
		t.Fatal(out)
	}
	paid := collectionData(t, h, "from=2026-10-06&to=2026-10-06&payment=paid")
	if paid["summary"].(map[string]any)["visitCount"] != float64(1) {
		t.Fatal("partly paid visit missing from paid drill-down", paid)
	}
}

func TestCollectionsCairoBoundsAndStoredAuthority(t *testing.T) {
	h := setup(t)
	for _, stamp := range []string{"2026-10-05T20:59:59Z", "2026-10-05T21:00:00.001Z", "2026-10-06T20:59:59Z", "2026-10-06T21:00:00Z"} {
		if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES(?,'p','consultation','normal','',?,4,'[]',?)`, stamp, stamp, stamp); err != nil {
			t.Fatal(err)
		}
	}
	if got := collectionData(t, h, "from=2026-10-06&to=2026-10-06")["summary"].(map[string]any)["visitCount"]; got != float64(3) {
		t.Fatal(got)
	}
	for _, query := range []string{"from=2026-02-30&to=2026-03-01", "from=2026-10-07&to=2026-10-06", "from=2024-01-01&to=2026-10-06", "payment=invalid"} {
		if code, _ := h.call("staff", "GET", "reports/collections?"+query, "", ""); code != 400 {
			t.Fatal(query, code)
		}
	}
	if code, _ := h.call("guardian", "GET", "reports/collections", "", ""); code != 404 {
		t.Fatal(code)
	}
	_, _ = h.db.Exec(`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`)
	if code, _ := h.call("staff", "GET", "reports/collections", "", ""); code != 403 {
		t.Fatal("stored revocation ignored", code)
	}
}

func TestCollectionsWorkbookIsRealXLSXWithEscapedText(t *testing.T) {
	h := receptionRefundFixture(t, "waiting", "cash")
	_, _ = h.db.Exec(`UPDATE patients SET name='=HYPERLINK("private") & <طفل>' WHERE id='p'`)
	r := httptest.NewRequest("GET", "/api/v1/staff/reports/collections/export?from=2026-10-06&to=2026-10-06&lang=ar", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"reports.read"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Content-Type"), "spreadsheetml") {
		t.Fatal(w.Code, w.Body.String())
	}
	z, err := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	text := ""
	for _, f := range z.File {
		if strings.HasPrefix(f.Name, "xl/worksheets/") {
			r, err := f.Open()
			if err != nil {
				t.Fatal(err)
			}
			b, _ := io.ReadAll(r)
			r.Close()
			text += string(b)
		}
	}
	if strings.Contains(text, "<f>") || !strings.Contains(text, "&lt;طفل&gt;") || !strings.Contains(text, "rightToLeft=\"1\"") {
		t.Fatal("unsafe or incomplete workbook", text)
	}
}

func TestCollectionsLedgerFeeIncludesAdjustments(t *testing.T) {
	h := receptionRefundFixture(t, "post_consultation", "cash")
	for _, q := range []string{
		`DELETE FROM appointment_payment_choices`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',10000,'s','2026-10-06T08:00:00Z')`,
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,original_id,reason,actor_id,created_at) VALUES('adjust','p','v','adjustment',-2000,'c','discount','s','2026-10-06T08:00:00Z')`,
		`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) VALUES('pay','p','v','cash',8000,'s','2026-10-06T08:00:00Z')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('alloc','pay','c',8000,'paid','s','2026-10-06T08:00:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	summary := collectionData(t, h, "from=2026-10-06&to=2026-10-06")["summary"].(map[string]any)
	if summary["feeMinor"] != float64(8000) || summary["unpaidMinor"] != float64(0) {
		t.Fatal(summary)
	}
}

func TestCollectionsGenericRefundFollowsReleasedVisitAllocations(t *testing.T) {
	for _, tc := range []struct {
		name              string
		receipt, refund   int64
		secondVisit       bool
		firstFee          int64
		wantVisitRefunds  map[string]float64
		wantPaid, wantNet float64
	}{
		{"single visit", 10000, 10000, false, 10000, map[string]float64{"v": 10000}, 10000, 0},
		{"receipt shared across visits", 10000, 7000, true, 6000, map[string]float64{"v": 3000, "v2": 4000}, 10000, 3000},
		{"refund includes unallocated credit", 15000, 12000, true, 6000, map[string]float64{"v": 3000, "v2": 4000}, 10000, 3000},
		{"only unallocated credit returned", 15000, 3000, true, 6000, map[string]float64{}, 10000, 10000},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := receptionRefundFixture(t, "post_consultation", "cash")
			if _, err := h.db.Exec(`DELETE FROM appointment_payment_choices`); err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('first-fee','p','v','consultation',?,'s','2026-10-05T08:00:00Z')`, tc.firstFee); err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) VALUES('receipt','p','v','cash',?,'s','2026-10-05T08:00:00Z')`, tc.receipt); err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('first-allocation','receipt','first-fee',?,'Paid','s','2026-10-05T08:00:00Z')`, tc.firstFee); err != nil {
				t.Fatal(err)
			}
			if tc.secondVisit {
				for _, statement := range []string{
					`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v2','p','review','normal','','2026-10-06T10:00:00Z',2,'[]','2026-10-06T10:00:00Z')`,
					`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('second-fee','p','v2','consultation',4000,'s','2026-10-05T08:00:00Z')`,
					`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('second-allocation','receipt','second-fee',4000,'Paid','s','2026-10-05T08:00:00Z')`,
				} {
					if _, err := h.db.Exec(statement); err != nil {
						t.Fatal(err)
					}
				}
			}
			h.create("register/open", `{"openingMinor":0}`, "open")
			refund := h.create("refunds", core.JSON(map[string]any{"paymentId": "receipt", "amountMinor": tc.refund, "reason": "Patient requested 100% review: _receipt_"}), "request")
			for _, action := range []struct{ name, body string }{{"approve", `{"version":1}`}, {"execute", `{"version":2,"reference":"Returned to patient"}`}} {
				if code, out := h.call("staff", "POST", "refunds/"+refund+"/"+action.name, action.body, action.name); code != 200 {
					t.Fatalf("%s: %d %v", action.name, code, out)
				}
			}
			out := collectionData(t, h, "from=2026-10-06&to=2026-10-06")
			summary := out["summary"].(map[string]any)
			for key, want := range map[string]float64{"paidMinor": tc.wantPaid, "netMinor": tc.wantNet, "unpaidMinor": 0} {
				if summary[key] != want {
					t.Errorf("%s: got %v, want %v", key, summary[key], want)
				}
			}
			for _, item := range out["visits"].([]any) {
				visit := item.(map[string]any)
				if got, want := visit["refundedMinor"], tc.wantVisitRefunds[visit["id"].(string)]; got != want {
					t.Errorf("visit %v refund: got %v, want %v", visit["id"], got, want)
				}
			}
			refunds := out["refunds"].([]any)
			if len(refunds) != len(tc.wantVisitRefunds) {
				t.Errorf("visit refund portions: got %v, want %v", refunds, tc.wantVisitRefunds)
			}
			ids := map[string]bool{}
			for _, item := range refunds {
				part := item.(map[string]any)
				if ids[part["id"].(string)] {
					t.Errorf("visit refund portions share a row identity: %v", refunds)
				}
				ids[part["id"].(string)] = true
				if got, want := part["amountMinor"], tc.wantVisitRefunds[part["visitId"].(string)]; got != want {
					t.Errorf("visit refund portion: got %v, want %v", part, want)
				}
			}
			movements := out["movements"].([]any)
			if len(movements) != 1 || movements[0].(map[string]any)["id"] != refund || movements[0].(map[string]any)["amountMinor"] != -float64(tc.refund) {
				t.Errorf("refund movement must retain its actual amount exactly once: %v", movements)
			}
			if got := out["movementSummary"].(map[string]any)["refundsMinor"]; got != float64(tc.refund) {
				t.Errorf("period refunds: got %v, want %v", got, tc.refund)
			}
		})
	}
}
