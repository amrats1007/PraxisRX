package operations

import (
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"sync"
	"testing"
	"time"
)

func seedConsultation(t *testing.T, h *harness, id string, amount int, paid bool) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) SELECT ?||'-charge',patient_id,id,'consultation',?,'s',arrived_at FROM visits WHERE id=?`, id, amount, id); err != nil {
		t.Fatal(err)
	}
	if paid && amount > 0 {
		settleConsultation(t, h, id)
	}
}
func settleConsultation(t *testing.T, h *harness, id string) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,actor_id,created_at) SELECT ?||'-payment',patient_id,visit_id,'cash',amount_minor,'s',created_at FROM charges WHERE visit_id=? AND original_id IS NULL`, id, id); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) SELECT ?||'-allocation',?||'-payment',id,amount_minor,'synthetic settlement','s',created_at FROM charges WHERE visit_id=? AND original_id IS NULL`, id, id, id); err != nil {
		t.Fatal(err)
	}
}
func TestRoomEntryRechecksTurnAndOperatingDayIndependentlyOfPayment(t *testing.T) {
	for _, tc := range []struct {
		name, day, want string
		order, amount   int
		paid, charge    bool
	}{
		{"unpaid", "2026-10-06", "", 1, 10000, false, true},
		{"non-head", "2026-10-06", "", 2, 10000, true, true},
		{"prior", "2026-10-05", "", 1, 10000, true, true},
		{"future", "2026-10-07", "visit_operating_day_mismatch", 1, 10000, true, true},
		{"missing", "2026-10-06", "", 1, 0, false, false},
		{"free", "2026-10-06", "", 1, 0, false, true},
		{"settled", "2026-10-06", "", 1, 10000, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			seedReceptionVisit(t, h, "v", "p", "waiting", tc.day+"T08:00:00Z", tc.order)
			if tc.order == 2 {
				seedReceptionVisit(t, h, "head", "q", "waiting", "2026-10-06T07:00:00Z", 1)
			}
			if tc.charge {
				seedConsultation(t, h, "v", tc.amount, tc.paid)
			}
			_, err := New(h.e).RoomEntry(t.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}, "enter", "v", 1)
			if tc.want == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			var domain *core.Error
			if !errors.As(err, &domain) || domain.Code != tc.want {
				t.Fatalf("want %s got %v", tc.want, err)
			}
			var n int
			h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions`).Scan(&n)
			if n != 0 {
				t.Fatal("denial wrote room", n)
			}
		})
	}
}
func TestMidnightOccupiedRoomCanExitWithoutCarryForward(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedConsultation(t, h, "v", 10000, true)
	h.post("visits/v/room-entry", `{"version":1}`, "enter", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 0, 0, 0, time.UTC) }
	h.post("visits/v/room-exit", `{"version":2}`, "exit", 200)
}

func TestConsultedVisitCanReenterWithoutNewVisitOrCharge(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedConsultation(t, h, "v", 10000, true)
	h.post("visits/v/room-entry", `{"version":1}`, "first-entry", 200)
	h.post("visits/v/room-exit", `{"version":2}`, "first-exit", 200)
	seedReceptionVisit(t, h, "next", "q", "waiting", "2026-10-06T08:30:00Z", 2)
	h.post("visits/v/room-entry", `{"version":3}`, "reentry", 200)
	h.post("visits/v/room-entry", `{"version":3}`, "reentry", 200)
	var visits, charges, sessions, active int
	h.db.QueryRow("SELECT COUNT(*) FROM visits WHERE id='v'").Scan(&visits)
	h.db.QueryRow("SELECT COUNT(*) FROM charges WHERE visit_id='v'").Scan(&charges)
	h.db.QueryRow("SELECT COUNT(*),SUM(CASE WHEN exited_at IS NULL THEN 1 ELSE 0 END) FROM room_sessions WHERE visit_id='v'").Scan(&sessions, &active)
	if visits != 1 || charges != 1 || sessions != 2 || active != 1 {
		t.Fatal("reentry duplicated visit, fee or active session", visits, charges, sessions, active)
	}
	h.post("visits/v/room-exit", `{"version":4}`, "second-exit", 200)
	h.post("visits/next/room-entry", `{"version":1}`, "next-entry", 200)
	h.post("visits/v/room-entry", `{"version":5}`, "occupied-reentry", 200)
	h.post("visits/next/room-exit", `{"version":2}`, "next-exit", 200)
	h.post("visits/v/room-exit", `{"version":6}`, "third-exit", 200)
	seedReceptionVisit(t, h, "duplicate", "p", "waiting", "2026-10-06T09:00:00Z", 3)
	h.post("visits/v/room-entry", `{"version":7}`, "duplicate-active-visit", 409)
}
func TestRoomEntryConcurrentDistinctAdmissionsBothSucceed(t *testing.T) {
	h := setup(t)
	for i, id := range []string{"p", "q"} {
		seedReceptionVisit(t, h, id, id, "waiting", "2026-10-06T08:00:00Z", i+1)
		seedConsultation(t, h, id, 10000, true)
	}
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for _, id := range []string{"p", "q"} {
		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "visits/"+id+"/room-entry", `{"version":1}`, "enter"+id)
			codes <- code
		}(id)
	}
	wg.Wait()
	close(codes)
	wins := 0
	for code := range codes {
		if code == 200 {
			wins++
		} else if code != 409 {
			t.Fatal(code)
		}
	}
	if wins != 2 {
		t.Fatal(wins)
	}
	var n int
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&n)
	if n != 2 {
		t.Fatal(n)
	}
}
func TestPreparationFiltersBeforePageAndScopedProjection(t *testing.T) {
	h := setup(t)
	for i, id := range []string{"empty", "partial", "complete", "free"} {
		seedReceptionVisit(t, h, id, "p", "waiting", "2026-10-06T08:00:00Z", i+1)
		seedConsultation(t, h, id, 0, false)
		requirements := `["chiefComplaint","weight"]`
		complaint := ""
		obs := `{}`
		if id == "partial" || id == "complete" {
			complaint = "private symptom"
		}
		if id == "complete" {
			obs = `{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}`
		}
		if id == "free" {
			requirements = `[]`
		}
		h.db.Exec(`UPDATE visits SET requirements=?,chief_complaint=?,observations=? WHERE id=?`, requirements, complaint, obs, id)
	}
	seedFilterAppointment(t, h, "expected", "q", "2026-10-06T10:00:00Z", "normal", "phone", "scheduled", "2026-10-06T08:00:00Z")
	for _, tc := range []struct {
		filter, id string
		count      int
	}{{"not_started", "empty", 1}, {"incomplete", "partial", 1}, {"complete", "complete", 2}} {
		data := receptionData(t, h, "?limit=1&preparation="+tc.filter, "queue.read", "visits.intake")
		rs := data["rows"].([]any)
		if len(rs) != 1 || rs[0].(map[string]any)["visitId"] != tc.id || data["counts"].(map[string]any)["waiting"] != float64(tc.count) || data["counts"].(map[string]any)["expected"] != float64(0) {
			t.Fatal(tc, data)
		}
	}
	data := receptionData(t, h, "?limit=1&offset=1&preparation=complete", "queue.read", "visits.intake")
	if data["rows"].([]any)[0].(map[string]any)["visitId"] != "free" || data["hasMore"] != false {
		t.Fatal(data)
	}
	for _, tc := range []struct {
		permission      string
		intake, payment bool
		status          int
	}{{"queue.read", false, false, 200}, {"visits.intake", true, false, 200}, {"clinical.read", true, false, 200}, {"clinical.write", false, false, 200}, {"results.capture", false, false, 200}, {"payments.record", false, false, 200}, {"patients.read", false, false, 403}, {"appointments.manage", false, false, 403}} {
		code, out := registrationCall(t, h, "GET", "reception/visits/complete/preparation", "", "", tc.permission)
		if code != tc.status {
			t.Fatal(tc, code, out)
		}
		if code != 200 {
			continue
		}
		d := out["data"].(map[string]any)
		_, intake := d["intake"]
		_, payment := d["payment"]
		if intake != tc.intake || payment != tc.payment {
			t.Fatal(tc, d)
		}
		row := d["visit"].(map[string]any)
		for _, key := range protectedVisitFields {
			if _, ok := row[key]; ok {
				t.Fatal("intake in row", row)
			}
		}
	}
	h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`)
	code, out := registrationCall(t, h, "GET", "reception/visits/complete/preparation", "", "", "*")
	if code != 200 {
		t.Fatal(code, out)
	}
	if _, ok := out["data"].(map[string]any)["intake"]; ok {
		t.Fatal("stale claimed authority leaked intake")
	}
	h.db.Exec(`UPDATE users SET must_change=1 WHERE id='s'`)
	code, _ = registrationCall(t, h, "GET", "reception/visits/complete/preparation", "", "", "*")
	if code != 403 {
		t.Fatal(code)
	}
}
func TestPreparationAppointmentFilterUsesVisitStateBeforePage(t *testing.T) {
	h := setup(t)
	for i, id := range []string{"expected", "incomplete", "complete"} {
		seedFilterAppointment(t, h, id, "p", fmt.Sprintf("2026-10-06T%02d:00:00Z", 9+i), "normal", "phone", "scheduled", "2026-10-06T08:00:00Z")
		if id == "expected" {
			continue
		}
		seedReceptionVisit(t, h, id, "p", "waiting", "2026-10-06T08:00:00Z", i)
		h.db.Exec(`UPDATE visits SET appointment_id=?,requirements='["weight"]' WHERE id=?`, id, id)
		seedConsultation(t, h, id, 0, false)
		if id == "complete" {
			h.db.Exec(`UPDATE visits SET observations='{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}' WHERE id=?`, id)
		}
	}
	code, out := appointmentFilterGET(t, h, "?limit=1&preparation=complete", "*")
	if code != 200 || len(out) != 1 || out[0].(map[string]any)["id"] != "complete" {
		t.Fatal(code, out)
	}
}
func TestQueueEditsIncludePreviousWaitingVisits(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "old", "p", "waiting", "2026-10-05T08:00:00Z", 2)
	seedReceptionVisit(t, h, "a", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedReceptionVisit(t, h, "b", "q", "waiting", "2026-10-06T08:30:00Z", 3)
	h.post("visits/b/queue", `{"version":1,"queueOrder":1,"reason":"urgent"}`, "reorder", 200)
	var order, version int
	h.db.QueryRow(`SELECT queue_order,version FROM visits WHERE id='old'`).Scan(&order, &version)
	if order != 3 || version != 2 {
		t.Fatal("previous waiting visit was not shifted with the queue", order, version)
	}
	h.post("visits/old/queue", `{"version":2,"queueOrder":1,"reason":"old"}`, "old-reorder", 200)
}
func TestRoomEntryIgnoresLegacyPendingTransferAndRechecksAuthority(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedConsultation(t, h, "v", 10000, true)
	if _, err := h.db.Exec(`INSERT INTO payment_reports(id,patient_id,visit_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,created_by,created_at) VALUES('pending','p','v',10000,'bank','{}','pending','2026-10-06T08:00:00Z','s','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	data := receptionData(t, h, "?payment=unpaid", "queue.read")
	r := data["rows"].([]any)[0].(map[string]any)["readiness"].(map[string]any)
	if r["paymentStatus"] != "unpaid" || r["settled"] != nil || r["hasPendingTransfer"] != nil {
		t.Fatal(r)
	}
	h.post("visits/v/room-entry", `{"version":1}`, "enter", 200)
	h.post("visits/v/room-entry", `{"version":1}`, "enter", 200)
	for _, statement := range []string{`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`, `UPDATE users SET permissions='["*"]',must_change=1 WHERE id='s'`, `UPDATE users SET must_change=0,active=0 WHERE id='s'`} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
		h.post("visits/v/room-entry", `{"version":1}`, "enter", 403)
	}
	var n int
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions`).Scan(&n)
	if n != 1 {
		t.Fatal(n)
	}
}
func TestPreparationScopedReadIdentityHistoryAndNoWrites(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-05T08:00:00Z", 1)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	var before int
	h.db.QueryRow(`SELECT total_changes()`).Scan(&before)
	code, out := registrationCall(t, h, "GET", "reception/visits/v/preparation", "", "", "queue.read")
	if code != 200 {
		t.Fatal(code, out)
	}
	row := out["data"].(map[string]any)["visit"].(map[string]any)
	if row["patientId"] != "p" || row["canonicalPatientId"] != "q" || row["operatingDay"] != "2026-10-05" {
		t.Fatal(row)
	}
	readiness := row["readiness"].(map[string]any)
	if readiness["paymentStatus"] != "unpaid" || readiness["reason"] != nil {
		t.Fatal(readiness)
	}
	for _, field := range []string{"settled", "payment", "adjustedMinor"} {
		if _, ok := readiness[field]; ok {
			t.Fatal(field, readiness)
		}
	}
	var reg, commands int
	h.db.QueryRow(`SELECT COUNT(*) FROM visit_registration`).Scan(&reg)
	h.db.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&commands)
	if reg != 0 || commands != 0 {
		t.Fatal("GET wrote sidecars/commands", reg, commands)
	}
	for _, status := range []string{"post_consultation", "cancelled"} {
		h.db.Exec(`UPDATE visits SET status=? WHERE id='v'`, status)
		code, _ = registrationCall(t, h, "GET", "reception/visits/v/preparation", "", "", "*")
		if code != 404 {
			t.Fatal(status, code)
		}
	}
	code, _ = registrationCall(t, h, "GET", "reception/visits/absent/preparation", "", "", "*")
	if code != 404 {
		t.Fatal(code)
	}
}
func TestCurrentCohortAcrossCairoDST(t *testing.T) {
	for _, tc := range []struct{ now, current, prior string }{{"2026-04-23T22:05:00Z", "2026-04-23T22:01:00Z", "2026-04-23T21:59:00Z"}, {"2026-10-29T22:05:00Z", "2026-10-29T22:01:00Z", "2026-10-29T21:59:00Z"}} {
		t.Run(tc.now, func(t *testing.T) {
			h := setup(t)
			now, err := time.Parse(time.RFC3339, tc.now)
			if err != nil {
				t.Fatal(err)
			}
			h.e.Now = func() time.Time { return now }
			seedReceptionVisit(t, h, "old", "p", "waiting", tc.prior, 1)
			seedReceptionVisit(t, h, "current", "q", "waiting", tc.current, 2)
			seedConsultation(t, h, "current", 0, false)
			h.post("visits/current/room-entry", `{"version":1}`, "not-next", 200)
			h.post("visits/current/room-exit", `{"version":2,"status":"waiting"}`, "return-to-waiting", 200)
			h.post("visits/old/room-entry", `{"version":1}`, "enter-old", 200)
			h.post("visits/old/room-exit", `{"version":2}`, "exit-old", 200)
			h.post("visits/current/room-entry", `{"version":3}`, "stale-position", 409)
			h.post("visits/current/room-entry", `{"version":4}`, "enter", 200)
			h.post("visits/old/carry-forward", `{"version":0,"reason":"late"}`, "stale", 409)
		})
	}
}
func TestCarryForwardKeepsTailOnSubsequentAutomaticOrder(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "old", "p", "waiting", "2026-10-05T08:00:00Z", 50)
	seedReceptionVisit(t, h, "current", "q", "waiting", "2026-10-06T08:00:00Z", 1)
	h.post("visits/old/carry-forward", `{"version":1,"reason":"resume today"}`, "carry", 200)
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err = New(h.e).autoOrderWaiting(t.Context(), tx); err != nil {
		t.Fatal(err)
	}
	var rank int
	if err = tx.QueryRow(`SELECT queue_order FROM visits WHERE id='old'`).Scan(&rank); err != nil || rank != 2 {
		t.Fatal(rank, err)
	}
}
