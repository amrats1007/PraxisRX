package operations

import (
	"crypto/sha256"
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestDailyLimitsLegacyIdempotencyReplayKeepsDefaultPayloadHash(t *testing.T) {
	for _, tc := range []struct{ path, action, body string }{
		{"appointments", "appointment.book", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"staff","notes":""}`},
		{"visits", "visit.arrive", `{"patientId":"p","appointmentId":"","visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00","chiefComplaint":"","observations":null,"lateArrivalReason":""}`},
	} {
		t.Run(tc.path, func(t *testing.T) {
			h := setup(t)
			// Emulate a successful command persisted by the preceding executable.
			digest := sha256.Sum256([]byte(tc.body))
			if _, err := h.db.Exec("INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('s','legacy',?,'p',?,'{\"id\":\"old-result\"}','2026-10-06T08:00:00Z')", tc.action, fmt.Sprintf("%x", digest)); err != nil {
				t.Fatal(err)
			}
			out := expectCapacityResponse(t, h, "staff", tc.path, tc.body, "legacy", 200, "")
			if out["data"].(map[string]any)["id"] != "old-result" {
				t.Fatal(out)
			}
		})
	}
}

func setDailyLimits(t *testing.T, h *harness, limits string) {
	t.Helper()
	raw := `{"opens":"00:00","closes":"23:55","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true},{"id":"followup","nameAr":"متابعة","nameEn":"Follow-up","durationMinutes":20,"priceMinor":50,"enabled":true}]`
	if limits != "" {
		raw += `,"dailyLimits":` + limits
	}
	raw += `}`
	if _, err := h.db.Exec("UPDATE settings SET value=? WHERE key='schedule'", raw); err != nil {
		t.Fatal(err)
	}
}

func capacityBooking(patient, start, kind, priority string, override bool) string {
	body := fmt.Sprintf(`{"patientId":%q,"startAt":%q,"visitType":%q,"priority":%q,"source":"staff"`, patient, start, kind, priority)
	if override {
		body += `,"capacityOverride":true`
	}
	return body + `}`
}

func expectCapacityResponse(t *testing.T, h *harness, portal, path, body, key string, want int, code string) map[string]any {
	t.Helper()
	status, out := h.call(portal, "POST", path, body, key)
	if status != want {
		t.Fatalf("%s expected %d got %d: %v", path, want, status, out)
	}
	if code != "" && out["error"].(map[string]any)["code"] != code {
		t.Fatalf("expected %s: %v", code, out)
	}
	return out
}

func TestDailyLimitsCombineAggregateTypePriorityAndWeekday(t *testing.T) {
	for _, tc := range []struct {
		name, limits, kind, priority, start string
		want                                int
	}{
		{"aggregate applies to another type", `[{"day":2,"normal":1}]`, "followup", "normal", "2026-10-06T14:00:00+03:00", 409},
		{"type quota reached", `[{"day":2,"normal":2,"visitTypes":[{"visitType":"consult","normal":1}]}]`, "consult", "normal", "2026-10-06T14:00:00+03:00", 409},
		{"other type has separate quota", `[{"day":2,"normal":2,"visitTypes":[{"visitType":"consult","normal":1},{"visitType":"followup","normal":1}]}]`, "followup", "normal", "2026-10-06T14:00:00+03:00", 200},
		{"urgent separate from normal", `[{"day":2,"normal":1,"urgent":1,"visitTypes":[{"visitType":"consult","normal":1,"urgent":1}]}]`, "consult", "urgent", "2026-10-06T14:00:00+03:00", 200},
		{"weekday independent", `[{"day":2,"normal":1},{"day":3,"normal":1}]`, "consult", "normal", "2026-10-07T14:00:00+03:00", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setDailyLimits(t, h, tc.limits)
			expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "first", 200, "")
			expectGuardianSlotsForBooking(t, h, capacityBooking("q", tc.start, tc.kind, tc.priority, false), tc.want)
		})
	}
}

func TestDailyLimitsLegacyUnlimitedAndZero(t *testing.T) {
	for _, tc := range []struct {
		name, limits, priority string
		want                   int
	}{
		{"legacy unlimited", "", "normal", 200},
		{"null unlimited", `[{"day":2,"normal":null}]`, "normal", 200},
		{"omitted priority unlimited", `[{"day":2,"normal":0}]`, "urgent", 200},
		{"zero normal", `[{"day":2,"normal":0}]`, "normal", 409},
		{"zero urgent", `[{"day":2,"urgent":0}]`, "urgent", 409},
		{"zero type", `[{"day":2,"visitTypes":[{"visitType":"consult","normal":0}]}]`, "normal", 409},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setDailyLimits(t, h, tc.limits)
			expectGuardianSlotsForBooking(t, h, capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", tc.priority, false), tc.want)
		})
	}
}

func TestDailyLimitsCancellationReleasesQuota(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	out := expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "first", 200, "")
	id := out["data"].(map[string]any)["id"].(string)
	body := capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false)
	expectGuardianSlotsForBooking(t, h, body, 409)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Changed plans"}`, "cancel", 200)
	expectGuardianSlotsForBooking(t, h, body, 200)
}

func seedCapacityAppointment(t *testing.T, h *harness, id, start, end, status, priority string) {
	t.Helper()
	if _, err := h.db.Exec("INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES(?,'p',?,?,'consult',?,'staff',100,?,'s','2026-10-06T08:00:00Z')", id, start, end, priority, status); err != nil {
		t.Fatal(err)
	}
}

func TestDailyLimitsElapsedArrivedAndNoShowStillCount(t *testing.T) {
	for _, status := range []string{"scheduled", "arrived", "no_show", "cancelled"} {
		t.Run(status, func(t *testing.T) {
			h := setup(t)
			setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
			seedCapacityAppointment(t, h, "earlier", "2026-10-06T06:00:00Z", "2026-10-06T06:20:00Z", status, "normal")
			want := 409
			if status == "cancelled" {
				want = 200
			}
			expectGuardianSlotsForBooking(t, h, capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false), want)
		})
	}
}

func TestDailyLimitsUseCairoCalendarBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name, start, end string
		want             int
	}{
		{"previous Cairo day", "2026-10-05T20:30:00Z", "2026-10-05T20:50:00Z", 200},
		{"Cairo midnight fractional", "2026-10-05T21:00:00.001Z", "2026-10-05T21:20:00.001Z", 409},
		{"last Cairo minute", "2026-10-06T20:59:59.999Z", "2026-10-06T21:19:59.999Z", 409},
		{"next Cairo midnight", "2026-10-06T21:00:00Z", "2026-10-06T21:20:00Z", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
			seedCapacityAppointment(t, h, "edge", tc.start, tc.end, "scheduled", "normal")
			expectGuardianSlotsForBooking(t, h, capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false), tc.want)
		})
	}
}

func TestDailyLimitsSlotsHideFromGuardiansButStaffCanConfirm(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":0,"urgent":1}]`)
	for _, tc := range []struct {
		portal, priority string
		capped           bool
	}{{"staff", "normal", true}, {"guardian", "normal", true}, {"staff", "urgent", false}, {"guardian", "urgent", false}} {
		status, out := h.call(tc.portal, "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority="+tc.priority, "", "")
		if status != 200 {
			t.Fatal(status, out)
		}
		slots := out["data"].([]any)
		if tc.portal == "guardian" && tc.capped {
			if len(slots) != 0 {
				t.Fatalf("guardian saw capped slots: %d", len(slots))
			}
			continue
		}
		if len(slots) == 0 {
			t.Fatalf("lost temporal slots for %s/%s", tc.portal, tc.priority)
		}
		for _, slot := range slots {
			if (slot.(map[string]any)["capacityReached"] == true) != tc.capped {
				t.Fatalf("wrong capacity flag: %v", slot)
			}
		}
	}
}

func TestDailyLimitsGuardianCannotOverride(t *testing.T) {
	for _, limits := range []string{"", `[{"day":2,"normal":0}]`} {
		h := setup(t)
		setDailyLimits(t, h, limits)
		expectPortalApprovalResponse(t, h, capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", true), "override", 400, "invalid_input")
		if limits != "" {
			expectGuardianSlotsForBooking(t, h, capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), 409)
		}
	}
}

func TestStaffDailyLimitsNeedNoOverrideAndReplayOnce(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":0,"visitTypes":[{"visitType":"consult","normal":0}]}]`)
	body := capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false)
	expectCapacityResponse(t, h, "staff", "appointments", body, "confirmed", 200, "")
	expectCapacityResponse(t, h, "staff", "appointments", body, "confirmed", 200, "")
	var appointments, histories, charges int
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
	h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges)
	h.db.QueryRow("SELECT COUNT(*) FROM registry_history").Scan(&histories)
	if appointments != 1 || histories != 0 || charges != 0 {
		t.Fatalf("appointments=%d histories=%d charges=%d", appointments, histories, charges)
	}
}

func TestDailyLimitsUnusedOverrideDoesNotRecordHistory(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", true), "book", 200, "")
	var n int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM registry_history").Scan(&n); err != nil || n != 0 {
		t.Fatalf("unused override history=%d err=%v", n, err)
	}
}

func TestStaffDailyLimitsDoNotConstrainReservationTimes(t *testing.T) {
	for _, tc := range []struct {
		name, patient, start, wantCode string
		seed                           bool
		want                           int
	}{
		{"overlap", "q", "2026-10-06T13:00:00+03:00", "", true, 200},
		{"nonoverlapping patient", "q", "2026-10-06T14:00:00+03:00", "", true, 200},
		{"closing boundary", "p", "2026-10-06T23:50:00+03:00", "", false, 200},
		{"off grid", "p", "2026-10-06T13:01:00+03:00", "", false, 200},
		{"past booking", "p", "2026-10-06T11:00:00+03:00", "", false, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setDailyLimits(t, h, `[{"day":2,"normal":0}]`)
			if tc.seed {
				seedCapacityAppointment(t, h, "reserved", "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", "scheduled", "normal")
			}
			expectCapacityResponse(t, h, "staff", "appointments", capacityBooking(tc.patient, tc.start, "consult", "normal", true), "override", tc.want, tc.wantCode)
		})
	}
}

func TestStaffDailyLimitsAllowConcurrentBookings(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i, patient := range []string{"p", "q"} {
		wg.Add(1)
		go func(i int, patient string) {
			defer wg.Done()
			status, _ := h.call("staff", "POST", "appointments", capacityBooking(patient, fmt.Sprintf("2026-10-06T%d:00:00+03:00", 13+i), "consult", "normal", false), patient)
			statuses <- status
		}(i, patient)
	}
	wg.Wait()
	close(statuses)
	winners, conflicts := 0, 0
	for status := range statuses {
		if status == 200 {
			winners++
		}
		if status == 409 {
			conflicts++
		}
	}
	if winners != 2 || conflicts != 0 {
		t.Fatalf("winners=%d conflicts=%d", winners, conflicts)
	}
}

func TestStaffDailyLimitsWalkinNeedsNoOverrideOrCharge(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":0}]`)
	body := `{"patientId":"p","slotAt":"2026-10-06T12:00:00+03:00","visitType":"consult","priority":"normal"}`
	expectCapacityResponse(t, h, "staff", "visits", body, "walkin", 200, "")
	expectCapacityResponse(t, h, "staff", "visits", body, "walkin", 200, "")
	var charges, appointments, histories int
	h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges)
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
	h.db.QueryRow("SELECT COUNT(*) FROM registry_history").Scan(&histories)
	if charges != 0 || appointments != 1 || histories != 0 {
		t.Fatalf("charges=%d appointments=%d histories=%d", charges, appointments, histories)
	}
}

func TestDailyLimitsArrivalDoesNotRecountExistingAppointment(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	out := expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "book", 200, "")
	id := out["data"].(map[string]any)["id"].(string)
	setDailyLimits(t, h, `[{"day":2,"normal":0}]`)
	h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"visitType":"consult","priority":"normal","slotAt":"2026-10-06T13:00:00+03:00"}`, id), "attend", 200)
	var n int
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&n)
	if n != 1 {
		t.Fatal(n)
	}
	// Another patient may reserve despite exhausted clinic capacity; attendance
	// must not duplicate the original reservation in the daily count.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 20, 0, 0, time.UTC) }
	expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false), "again", 200, "")
}
