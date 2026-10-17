package operations

import (
	"fmt"
	"runtime"
	"testing"
	"time"
)

// Method metadata is independent of the historical accounting ledger.
func seedReceptionMethod(t *testing.T, h *harness, id, mode string) {
	t.Helper()
	ap := "method-" + id
	seedFilterAppointment(t, h, ap, "p", "2026-10-06T10:00:00Z", "normal", "staff", "arrived", "2026-10-06T08:00:00Z")
	if _, err := h.db.Exec("UPDATE visits SET appointment_id=? WHERE id=?", ap, id); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec("INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES(?,?,'')", ap, mode); err != nil {
		t.Fatal(err)
	}
}

func TestReceptionPaymentChoiceReaderScale(t *testing.T) {
	h := setup(t)
	exec := func(q string) {
		t.Helper()
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<3000) INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) SELECT printf('scale-%05d',i),'p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone',10000,'s','now' FROM n`)
	exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode) VALUES('scale-03000','cash')`)
	for _, query := range []string{"?sort=slot&limit=1", "?sort=slot&payment=paid&limit=1"} {
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		start := time.Now()
		code, rows := appointmentFilterGET(t, h, query, "appointments.manage")
		runtime.ReadMemStats(&after)
		if code != 200 || len(rows) != 1 {
			t.Fatal(code, rows)
		}
		want := "scale-00001"
		if query != "?sort=slot&limit=1" {
			want = "scale-03000"
		}
		if rows[0].(map[string]any)["id"] != want {
			t.Fatal(rows)
		}
		t.Logf("appointments=3000 query=%s elapsed=%s allocatedBytes=%d", query, time.Since(start), after.TotalAlloc-before.TotalAlloc)
	}
	exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000) INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) SELECT printf('previous-%05d',i),'p',printf('scale-%05d',i),'consult','normal','2026-10-05T10:00:00Z','2026-10-05T10:00:00Z',i,'[]','now' FROM n`)
	exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode) VALUES('scale-01000','cash')`)
	for _, query := range []string{"?status=previous&limit=1", "?status=previous&payment=paid&limit=1"} {
		code, out := receptionGET(t, h, query, "queue.read")
		if code != 200 {
			t.Fatal(code, out)
		}
		rows := out["data"].(map[string]any)["rows"].([]any)
		want := 1
		if query != "?status=previous&limit=1" {
			want = 1000
		}
		if len(rows) != 1 || rows[0].(map[string]any)["visitId"] != fmt.Sprintf("previous-%05d", want) {
			t.Fatal(rows)
		}
	}
}

func TestReceptionLegacyTransferReportsDoNotDeterminePaymentChoice(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "unpaid", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedReceptionVisit(t, h, "paid", "p", "waiting", "2026-10-06T08:00:00Z", 2)
	seedReceptionMethod(t, h, "paid", "cash")
	seedConsultation(t, h, "unpaid", 10000, true)
	seedConsultation(t, h, "paid", 10000, false)
	// An old receipt/settlement and many pending reports must not override the recorded method.
	if _, err := h.db.Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<40000) INSERT INTO payment_reports(id,patient_id,visit_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,status,created_by,created_at) SELECT printf('legacy-%06d',i),'p','unpaid',100,'bank','{}',printf('legacy-%06d',i),'2026-10-06T08:00:00Z','pending','s','now' FROM n`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ filter, id, status string }{{"paid", "paid", "paid"}, {"unpaid", "unpaid", "unpaid"}} {
		data := receptionData(t, h, "?attendedOnly=true&payment="+tc.filter, "queue.read")
		rows := data["rows"].([]any)
		if len(rows) != 1 || rows[0].(map[string]any)["visitId"] != tc.id {
			t.Fatal(data)
		}
		readiness := rows[0].(map[string]any)["readiness"].(map[string]any)
		if readiness["paymentStatus"] != tc.status || readiness["payment"] != nil || readiness["hasPendingTransfer"] != nil {
			t.Fatal(readiness)
		}
	}
}
