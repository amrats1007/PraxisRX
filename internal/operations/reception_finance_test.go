package operations

import (
	"fmt"
	"runtime"
	"testing"
	"time"
)

// Synthetic scale probe verifies late matches survive financial filtering before
// pagination. Timings/allocations are evidence, not machine-sensitive assertions.
func TestReceptionFinancialReaderScale(t *testing.T) {
	h := setup(t)
	_, err := h.db.Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<3000) INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) SELECT printf('scale-%05d',i),'p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone',CASE WHEN i=3000 THEN 0 ELSE 10000 END,'s','now' FROM n`)
	if err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"?sort=slot&limit=1", "?sort=slot&payment=settled&limit=1"} {
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		start := time.Now()
		code, rows := appointmentFilterGET(t, h, query, "*")
		elapsed := time.Since(start)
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
		t.Logf("appointments candidates=3000 query=%s elapsed=%s allocatedBytes=%d", query, elapsed, after.TotalAlloc-before.TotalAlloc)
	}
	_, err = h.db.Exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000) INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) SELECT printf('previous-%05d',i),'p','consult','normal','2026-10-05T10:00:00Z','2026-10-05T10:00:00Z',i,'[]','now' FROM n`)
	if err != nil {
		t.Fatal(err)
	}
	_, err = h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) SELECT 'charge-'||id,patient_id,id,'consultation',CASE WHEN queue_order=1000 THEN 0 ELSE 10000 END,'s','now' FROM visits`)
	if err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"?status=previous&limit=1", "?status=previous&payment=settled&limit=1"} {
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		start := time.Now()
		code, out := receptionGET(t, h, query, "*")
		elapsed := time.Since(start)
		runtime.ReadMemStats(&after)
		if code != 200 {
			t.Fatal(code, out)
		}
		data := out["data"].(map[string]any)
		rows := data["rows"].([]any)
		if len(rows) != 1 {
			t.Fatal(data)
		}
		want := 1
		if query != "?status=previous&limit=1" {
			want = 1000
		}
		if rows[0].(map[string]any)["visitId"] != fmt.Sprintf("previous-%05d", want) {
			t.Fatal(rows)
		}
		t.Logf("day candidates=4000 previous=1000 query=%s elapsed=%s allocatedBytes=%d", query, elapsed, after.TotalAlloc-before.TotalAlloc)
	}
}

// This probe contains report history: increasing report count must not multiply
// the work of every no-match visit. Timings are logged separately from correctness.
func TestReceptionPendingTransferPopulatedHistoryScale(t *testing.T) {
	h := setup(t)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := h.db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at,status) VALUES('unrelated','q','consult','normal','2026-10-01T10:00:00Z','2026-10-01T10:00:00Z',0,'[]','now','cancelled')`)
	addVisits := func(from, to int) {
		exec(`WITH RECURSIVE n(i) AS (SELECT ? UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) SELECT printf('history-a-%05d',i),'p','2026-10-05T10:00:00Z','2026-10-05T10:20:00Z','consult','normal','phone',0,'s','now' FROM n`, from, to)
		exec(`WITH RECURSIVE n(i) AS (SELECT ? UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at,status) SELECT printf('history-v-%05d',i),'p',printf('history-a-%05d',i),'consult','normal','2026-10-05T10:00:00Z','2026-10-05T10:00:00Z',i,'[]','now',CASE WHEN i=1 THEN 'in_room' ELSE 'waiting' END FROM n`, from, to)
		exec(`INSERT INTO charges(id,patient_id,visit_id,appointment_id,description,amount_minor,actor_id,created_at) SELECT 'charge-'||id,patient_id,id,appointment_id,'consultation',0,'s','now' FROM visits v WHERE v.id LIKE 'history-v-%' AND NOT EXISTS(SELECT 1 FROM charges c WHERE c.visit_id=v.id)`)
	}
	addReports := func(from, to int) {
		exec(`WITH RECURSIVE n(i) AS (SELECT ? UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO payment_reports(id,patient_id,visit_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,status,created_by,created_at) SELECT printf('report-history-%06d',i),'q','unrelated',100,'bank','{}',printf('history-ref-%06d',i),'2026-10-01T09:00:00Z',CASE i%3 WHEN 0 THEN 'pending' WHEN 1 THEN 'verified' ELSE 'rejected' END,'s','now' FROM n`, from, to)
	}
	addVisits(1, 50)
	exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('history-room','history-v-00001','now','s')`)
	addReports(1, 10000)
	checkNoMatch := func(visits, reports int) {
		start := time.Now()
		code, rows := appointmentFilterGET(t, h, "?sort=slot&payment=transfer_pending&limit=1", "*")
		if code != 200 || len(rows) != 0 {
			t.Fatal(code, rows)
		}
		t.Logf("no-match historical appointments visits=%d reports=%d elapsed=%s", visits, reports, time.Since(start))
		start = time.Now()
		code, out := receptionGET(t, h, "?status=previous&payment=transfer_pending&limit=1", "*")
		if code != 200 {
			t.Fatal(code, out)
		}
		data := out["data"].(map[string]any)
		if len(data["rows"].([]any)) != 0 || data["counts"].(map[string]any)["waiting"] != float64(0) {
			t.Fatal(data)
		}
		if data["room"].(map[string]any)["readiness"].(map[string]any)["hasPendingTransfer"] != false {
			t.Fatal(data)
		}
		t.Logf("no-match previous waiting visits=%d reports=%d elapsed=%s", visits, reports, time.Since(start))
	}
	checkNoMatch(50, 10000)
	addReports(10001, 40000)
	checkNoMatch(50, 40000)
	addVisits(51, 200)
	checkNoMatch(200, 40000)
	exec(`INSERT INTO payment_reports(id,patient_id,visit_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,status,created_by,created_at) VALUES('late-direct','p','history-v-00199',100,'bank','{}','late-direct','2026-10-05T09:00:00Z','pending','s','now'),('late-linked','p',NULL,100,'bank','{}','late-linked','2026-10-05T09:00:00Z','pending','s','now'),('released-report','p',NULL,100,'bank','{}','released-report','2026-10-05T09:00:00Z','pending','s','now'),('general-patient','p',NULL,100,'bank','{}','general-patient','2026-10-05T09:00:00Z','pending','s','now'),('room-pending','p','history-v-00001',100,'bank','{}','room-pending','2026-10-05T09:00:00Z','pending','s','now')`)
	exec(`INSERT INTO appointment_transfer_reports(report_id,appointment_id,state,actor_id,created_at,updated_at,reason) VALUES('late-linked','history-a-00200','linked','s','now','now','fixture'),('released-report','history-a-00198','released','s','now','now','cancelled')`)
	for offset := 0; offset < 3; offset++ {
		query := fmt.Sprintf("?status=previous&sort=queue&payment=transfer_pending&limit=1&offset=%d", offset)
		code, ap := appointmentFilterGET(t, h, query, "*")
		if code != 200 {
			t.Fatal(code, ap)
		}
		code, out := receptionGET(t, h, query, "*")
		if code != 200 {
			t.Fatal(code, out)
		}
		data := out["data"].(map[string]any)
		day := data["rows"].([]any)
		if data["counts"].(map[string]any)["waiting"] != float64(2) || data["room"].(map[string]any)["readiness"].(map[string]any)["hasPendingTransfer"] != true {
			t.Fatal(data)
		}
		if offset == 2 {
			if len(ap) != 0 || len(day) != 0 {
				t.Fatal(ap, day)
			}
			continue
		}
		if len(ap) != 1 || len(day) != 1 {
			t.Fatal(ap, day)
		}
		want := fmt.Sprintf("history-a-%05d", 199+offset)
		if ap[0].(map[string]any)["id"] != want || day[0].(map[string]any)["appointmentId"] != want {
			t.Fatal(ap, day)
		}
		if data["hasMore"] != (offset == 0) {
			t.Fatal(data)
		}
	}
}
