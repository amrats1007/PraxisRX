package operations

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strings"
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
			code := ""
			if tc.want == 409 {
				code = "daily_visit_limit"
			}
			expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("q", tc.start, tc.kind, tc.priority, false), "second", tc.want, code)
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
			code := ""
			if tc.want == 409 {
				code = "daily_visit_limit"
			}
			expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", tc.priority, false), "book", tc.want, code)
		})
	}
}

func TestDailyLimitsCancellationReleasesQuota(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	out := expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "first", 200, "")
	id := out["data"].(map[string]any)["id"].(string)
	body := capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false)
	expectCapacityResponse(t, h, "staff", "appointments", body, "second", 409, "daily_visit_limit")
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Changed plans"}`, "cancel", 200)
	expectCapacityResponse(t, h, "staff", "appointments", body, "second", 200, "")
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
			want, code := 409, "daily_visit_limit"
			if status == "cancelled" {
				want, code = 200, ""
			}
			expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false), "second", want, code)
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
			code := ""
			if tc.want == 409 {
				code = "daily_visit_limit"
			}
			expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("q", "2026-10-06T14:00:00+03:00", "consult", "normal", false), "second", tc.want, code)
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
		expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", true), "override", 403, "forbidden")
		if limits != "" {
			expectCapacityResponse(t, h, "guardian", "appointments", capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false), "standard", 409, "daily_visit_limit")
		}
	}
}

func TestDailyLimitsOverrideRetainsSnapshotAndReplaysOnce(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":0,"visitTypes":[{"visitType":"consult","normal":0}]}]`)
	body := capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", false)
	expectCapacityResponse(t, h, "staff", "appointments", body, "confirmed", 409, "daily_visit_limit")
	body = capacityBooking("p", "2026-10-06T13:00:00+03:00", "consult", "normal", true)
	out := expectCapacityResponse(t, h, "staff", "appointments", body, "confirmed", 200, "")
	id := out["data"].(map[string]any)["id"]
	expectCapacityResponse(t, h, "staff", "appointments", body, "confirmed", 200, "")
	var appointments, histories, charges int
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
	h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges)
	h.db.QueryRow("SELECT COUNT(*) FROM registry_history").Scan(&histories)
	if appointments != 1 || histories != 1 || charges != 0 {
		t.Fatalf("appointments=%d histories=%d charges=%d", appointments, histories, charges)
	}
	var raw, actor, stamp string
	if err := h.db.QueryRow("SELECT body,actor_id,created_at FROM registry_history").Scan(&raw, &actor, &stamp); err != nil {
		t.Fatal(err)
	}
	var history map[string]any
	if err := json.Unmarshal([]byte(raw), &history); err != nil {
		t.Fatal(err)
	}
	if history["action"] != "booking_capacity_override" || history["appointmentId"] != id || history["day"] != "2026-10-06" || history["visitType"] != "consult" || history["priority"] != "normal" || history["confirmed"] != true || history["dailyLimit"] != float64(0) || history["typeLimit"] != float64(0) || history["dailyCount"] != float64(0) || history["typeCount"] != float64(0) || actor != "s" || stamp != "2026-10-06T09:00:00Z" {
		t.Fatalf("missing override provenance: %s actor=%s stamp=%s", raw, actor, stamp)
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

func TestDailyLimitsOverrideKeepsOtherReservationRules(t *testing.T) {
	for _, tc := range []struct {
		name, patient, start, wantCode string
		seed                           bool
		want                           int
	}{
		{"overlap", "q", "2026-10-06T13:00:00+03:00", "slot_unavailable", true, 409},
		{"active patient", "p", "2026-10-06T14:00:00+03:00", "patient_reservation_active", true, 409},
		{"closing boundary", "p", "2026-10-06T23:50:00+03:00", "clinic_closed", false, 409},
		{"off grid", "p", "2026-10-06T13:01:00+03:00", "slot_grid", false, 400},
		{"past booking", "p", "2026-10-06T11:00:00+03:00", "past_appointment", false, 400},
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

func TestDailyLimitsConcurrentDifferentSlotsHaveOneWinner(t *testing.T) {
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
	if winners != 1 || conflicts != 1 {
		t.Fatalf("winners=%d conflicts=%d", winners, conflicts)
	}
}

func TestDailyLimitsWalkinRequiresConfirmationAndChargesOnce(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":0}]`)
	body := `{"patientId":"p","slotAt":"2026-10-06T12:00:00+03:00","visitType":"consult","priority":"normal"}`
	expectCapacityResponse(t, h, "staff", "visits", body, "walkin", 409, "daily_visit_limit")
	body = strings.TrimSuffix(body, "}") + `,"capacityOverride":true}`
	expectCapacityResponse(t, h, "staff", "visits", body, "walkin", 200, "")
	expectCapacityResponse(t, h, "staff", "visits", body, "walkin", 200, "")
	var charges, appointments, histories int
	h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges)
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments)
	h.db.QueryRow("SELECT COUNT(*) FROM registry_history").Scan(&histories)
	if charges != 1 || appointments != 1 || histories != 1 {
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
	// The patient can book again after scheduled end, but the daily count stays used.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 20, 0, 0, time.UTC) }
	expectCapacityResponse(t, h, "staff", "appointments", capacityBooking("p", "2026-10-06T14:00:00+03:00", "consult", "normal", false), "again", 409, "daily_visit_limit")
}
