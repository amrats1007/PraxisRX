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
