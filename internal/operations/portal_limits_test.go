package operations

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

func setPortalLimits(t *testing.T, h *harness, limits string) {
	t.Helper()
	setDailyLimits(t, h, "")
	if _, err := h.db.Exec("UPDATE settings SET value=json_set(value,'$.portalLimits',json(?)) WHERE key='schedule'", limits); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec("INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('bq','g','q','parent','s','2026-10-06T08:00:00Z','verified identity')"); err != nil {
		t.Fatal(err)
	}
}

func seedPortalAppointment(t *testing.T, h *harness, id, start, end, status, kind, priority, source, actor string) {
	t.Helper()
	if _, err := h.db.Exec("INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES(?,'p',?,?,?,?,?,100,?,?,'2026-10-06T08:00:00Z')", id, start, end, kind, priority, source, status, actor); err != nil {
		t.Fatal(err)
	}
}

func TestPortalLimitsCombineDailyTypeAndFutureAcrossPriorities(t *testing.T) {
	for _, tc := range []struct {
		name, limits, kind, priority, start string
		want                                int
	}{
		{"daily across types and priorities", `{"daily":1}`, "followup", "urgent", "2026-10-06T14:00:00+03:00", 409},
		{"type across priorities", `{"daily":3,"visitTypes":[{"visitType":"consult","daily":1}]}`, "consult", "urgent", "2026-10-06T14:00:00+03:00", 409},
		{"other type remains available", `{"visitTypes":[{"visitType":"consult","daily":1}]}`, "followup", "normal", "2026-10-06T14:00:00+03:00", 200},
		{"other day remains available", `{"daily":1}`, "consult", "normal", "2026-10-07T14:00:00+03:00", 200},
		{"future total spans days", `{"total":1}`, "followup", "urgent", "2026-10-07T14:00:00+03:00", 409},
		{"null caps unlimited", `{"daily":null,"total":null}`, "consult", "urgent", "2026-10-06T14:00:00+03:00", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setPortalLimits(t, h, tc.limits)
			expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "first", 200, "")
			code := ""
			if tc.want == 409 {
				code = "portal_booking_limit"
			}
			expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("q", tc.start, tc.kind, tc.priority, false), "second", tc.want, code)
		})
	}
}

func TestPortalLimitsZeroBlocksOnlyGuardianAndCannotBeOverridden(t *testing.T) {
	for _, limits := range []string{`{"daily":0}`, `{"total":0}`, `{"visitTypes":[{"visitType":"consult","daily":0}]}`} {
		h := setup(t)
		setPortalLimits(t, h, limits)
		expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "blocked", 409, "portal_booking_limit")
		expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", true), "override", 403, "forbidden")
		expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "staff", 200, "")
	}
}

func TestPortalLimitsStaffSourceTextDoesNotConsumePortalQuota(t *testing.T) {
	h := setup(t)
	setPortalLimits(t, h, `{"daily":1,"total":1,"visitTypes":[{"visitType":"consult","daily":1}]}`)
	seedPortalAppointment(t, h, "staff-booking", "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", "scheduled", "consult", "normal", "guardian", "s")
	expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false), "portal", 200, "")
}

func TestPortalLimitsAggregateAcrossGuardianAccountsAndHideFullSlots(t *testing.T) {
	h := setup(t)
	setPortalLimits(t, h, `{"daily":1,"total":1,"visitTypes":[{"visitType":"consult","daily":1}]}`)
	if _, err := h.db.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,active,created_at) VALUES('g2','guardian','g2','Other guardian','x','[]',0,'2026-10-06T08:00:00Z')"); err != nil {
		t.Fatal(err)
	}
	seedPortalAppointment(t, h, "other-guardian-booking", "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", "scheduled", "consult", "normal", "guardian", "g2")
	expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "urgent", false), "portal", 409, "portal_booking_limit")
	status, out := h.call("guardian", "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority=urgent", "", "")
	if status != 200 || len(out["data"].([]any)) != 0 {
		t.Fatalf("full clinic portal quota offered slots: %d %v", status, out)
	}
}

func TestPortalLimitsCancellationReleasesQuotaAndReplayDoesNotRecount(t *testing.T) {
	h := setup(t)
	setPortalLimits(t, h, `{"daily":1,"total":1,"visitTypes":[{"visitType":"consult","daily":1}]}`)
	body := capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "urgent", false)
	out := expectCapacityResponse(t, h, "guardian", "appointments", body, "first", 200, "")
	id := out["data"].(map[string]any)["id"].(string)
	replay := expectCapacityResponse(t, h, "guardian", "appointments", body, "first", 200, "")
	if replay["data"].(map[string]any)["id"] != id {
		t.Fatal(replay)
	}
	body = capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false)
	expectCapacityResponse(t, h, "guardian", "appointments", body, "second", 409, "portal_booking_limit")
	expectCapacityResponse(t, h, "guardian", "appointments/"+id+"/cancel", `{"version":1,"reason":"Changed plans"}`, "cancel", 200, "")
	expectCapacityResponse(t, h, "guardian", "appointments", body, "second", 200, "")
	var n int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&n); err != nil || n != 2 {
		t.Fatalf("appointments=%d err=%v", n, err)
	}
}

func TestPortalDailyLimitsCountElapsedArrivedAndNoShow(t *testing.T) {
	for _, status := range []string{"scheduled", "arrived", "no_show", "cancelled"} {
		t.Run(status, func(t *testing.T) {
			h := setup(t)
			setPortalLimits(t, h, `{"daily":1}`)
			seedPortalAppointment(t, h, "earlier", "2026-10-06T06:00:00Z", "2026-10-06T06:20:00Z", status, "consult", "normal", "guardian", "g")
			want, code := 409, "portal_booking_limit"
			if status == "cancelled" {
				want, code = 200, ""
			}
			expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "urgent", false), "new", want, code)
		})
	}
}

func TestPortalTotalLimitReleasesAtScheduledEnd(t *testing.T) {
	for _, tc := range []struct {
		name, end, status string
		want              int
	}{
		{"end still future", "2026-10-06T09:05:00Z", "scheduled", 409},
		{"arrived still active", "2026-10-06T09:05:00Z", "arrived", 409},
		{"exact scheduled end", "2026-10-06T09:00:00Z", "scheduled", 200},
		{"elapsed no-show", "2026-10-06T08:00:00Z", "no_show", 200},
		{"cancelled future", "2026-10-06T10:00:00Z", "cancelled", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setPortalLimits(t, h, `{"total":1}`)
			seedPortalAppointment(t, h, "earlier", "2026-10-06T07:00:00Z", tc.end, tc.status, "consult", "normal", "guardian", "g")
			code := ""
			if tc.want == 409 {
				code = "portal_booking_limit"
			}
			expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("q", "2026-10-07T14:00:00+03:00", "consult", "normal", false), "new", tc.want, code)
		})
	}
}

func TestPortalDailyLimitsUseCairoDateBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name, start, end string
		want             int
	}{
		{"before day", "2026-10-05T20:30:00Z", "2026-10-05T20:50:00Z", 200},
		{"day beginning", "2026-10-05T21:00:00Z", "2026-10-05T21:20:00Z", 409},
		{"day end", "2026-10-06T20:30:00Z", "2026-10-06T20:50:00Z", 409},
		{"next day", "2026-10-06T21:00:00Z", "2026-10-06T21:20:00Z", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setPortalLimits(t, h, `{"daily":1}`)
			seedPortalAppointment(t, h, "edge", tc.start, tc.end, "scheduled", "consult", "normal", "guardian", "g")
			code := ""
			if tc.want == 409 {
				code = "portal_booking_limit"
			}
			expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "urgent", false), "new", tc.want, code)
		})
	}
}

func TestPortalLimitsSlotsHideCapacityOnlyFromGuardians(t *testing.T) {
	for _, limits := range []string{`{"daily":0}`, `{"total":0}`, `{"visitTypes":[{"visitType":"consult","daily":0}]}`} {
		h := setup(t)
		setPortalLimits(t, h, limits)
		for _, portal := range []string{"guardian", "staff"} {
			status, out := h.call(portal, "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority=urgent", "", "")
			if status != 200 {
				t.Fatal(status, out)
			}
			slots := out["data"].([]any)
			if portal == "guardian" && len(slots) != 0 {
				t.Fatalf("guardian saw capped slots: %d", len(slots))
			}
			if portal == "staff" && len(slots) == 0 {
				t.Fatal("staff lost temporal slots")
			}
		}
	}
}

func TestPortalLimitsConcurrentDifferentDaysHaveOneWinner(t *testing.T) {
	h := setup(t)
	setPortalLimits(t, h, `{"total":1}`)
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i, patient := range []string{"p", "q"} {
		wg.Add(1)
		go func(i int, patient string) {
			defer wg.Done()
			status, _ := h.call("guardian", "POST", "appointments", capacityBooking(patient, fmt.Sprintf("2026-10-%02dT14:00:00+03:00", 6+i), "consult", "normal", false), patient)
			statuses <- status
		}(i, patient)
	}
	wg.Wait()
	close(statuses)
	wins, conflicts := 0, 0
	for status := range statuses {
		if status == 200 {
			wins++
		}
		if status == 409 {
			conflicts++
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatalf("wins=%d conflicts=%d", wins, conflicts)
	}
}

func TestNormalAndUrgentUseSharedDurationAndIndependentPrice(t *testing.T) {
	h := setup(t)
	for _, tc := range []struct {
		priority string
		price    float64
	}{{"normal", 10000}, {"urgent", 12000}} {
		status, out := h.call("staff", "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority="+tc.priority, "", "")
		if status != 200 {
			t.Fatal(status, out)
		}
		slot := out["data"].([]any)[0].(map[string]any)
		start, _ := time.Parse(time.RFC3339, slot["startAt"].(string))
		end, _ := time.Parse(time.RFC3339, slot["endAt"].(string))
		if end.Sub(start) != 20*time.Minute || slot["priceMinor"] != tc.price {
			t.Fatalf("%s slot=%v", tc.priority, slot)
		}
	}
	out := expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "urgent", false), "urgent", 200, "")
	appointment := out["data"].(map[string]any)
	if appointment["endAt"] != "2026-10-06T10:20:00Z" || appointment["priceMinor"] != float64(12000) {
		t.Fatal(appointment)
	}
}

func TestSharedDurationPreservesExistingUrgentReservationInterval(t *testing.T) {
	h := setup(t)
	seedPortalAppointment(t, h, "legacy-urgent", "2026-10-06T10:00:00Z", "2026-10-06T10:30:00Z", "scheduled", "consult", "urgent", "staff", "s")
	expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("q", "2026-10-06T13:25:00+03:00", "consult", "normal", false), "overlap", 409, "slot_unavailable")
	expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("q", "2026-10-06T13:30:00+03:00", "consult", "urgent", false), "next", 200, "")
	var end string
	if err := h.db.QueryRow("SELECT end_at FROM appointments WHERE id='legacy-urgent'").Scan(&end); err != nil || end != "2026-10-06T10:30:00Z" {
		t.Fatalf("existing urgent interval changed: %s %v", end, err)
	}
}
