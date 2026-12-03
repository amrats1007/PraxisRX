package operations

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"
)

func persistWeeklySchedule(t *testing.T, h *harness) {
	t.Helper()
	// Deliberately broad legacy hours prove the explicit weekday hours take precedence.
	raw := `{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"weeklyHours":[{"day":0,"opens":"09:03","closes":"10:00"},{"day":1,"opens":"14:00","closes":"15:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"urgentDurationMinutes":30,"priceMinor":10000,"urgentPriceMinor":12000,"enabled":true}]}`
	if _, err := h.db.Exec("UPDATE settings SET value=? WHERE key='schedule'", raw); err != nil {
		t.Fatal(err)
	}
}

func TestPersistedWeeklyScheduleOffersSlotsForRequestedWeekday(t *testing.T) {
	for _, tc := range []struct {
		day, first, last string
		count            int
	}{
		{"2026-10-11", "2026-10-11T06:05:00Z", "2026-10-11T06:40:00Z", 8},
		{"2026-10-12", "2026-10-12T11:00:00Z", "2026-10-12T11:40:00Z", 9},
		{"2026-10-13", "", "", 0},
	} {
		t.Run(tc.day, func(t *testing.T) {
			h := setup(t)
			persistWeeklySchedule(t, h)
			for _, portal := range []string{"staff", "guardian"} {
				code, out := h.call(portal, "GET", "appointments/slots?day="+tc.day+"&visitType=consult", "", "")
				if code != 200 {
					t.Fatal(code, out)
				}
				slots := out["data"].([]any)
				if len(slots) != tc.count {
					t.Fatalf("%s slots=%d, want %d", portal, len(slots), tc.count)
				}
				if tc.count > 0 {
					first := slots[0].(map[string]any)
					last := slots[len(slots)-1].(map[string]any)
					if first["startAt"] != tc.first || last["startAt"] != tc.last || first["priceMinor"] != float64(10000) {
						t.Fatalf("wrong %s slot bounds: first=%v last=%v", portal, first, last)
					}
				}
			}
		})
	}
}

// Guardians ask for a day; staff choose the time when booking. The weekly
// schedule decides which days can be requested.
func TestPersistedWeeklyScheduleEnforcesGuardianRequestBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name, day, priority string
		status              int
	}{
		{"Sunday is open", "2026-10-11", "normal", 200},
		{"Monday is open", "2026-10-12", "normal", 200},
		{"Monday is open for urgent visits", "2026-10-12", "urgent", 200},
		{"Tuesday is closed", "2026-10-13", "normal", 409},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			persistWeeklySchedule(t, h)
			input, err := json.Marshal(map[string]string{"patientId": "p", "day": tc.day, "visitType": "consult", "priority": tc.priority})
			if err != nil {
				t.Fatal(err)
			}
			code, out := h.call("guardian", "POST", "booking-requests", string(input), "book")
			if code != tc.status {
				t.Fatalf("status=%d, want %d: %v", code, tc.status, out)
			}
			var count int
			if err := h.db.QueryRow("SELECT COUNT(*) FROM booking_requests").Scan(&count); err != nil {
				t.Fatal(err)
			}
			if (count == 1) != (tc.status == 200) {
				t.Fatalf("booking persisted=%d, response status=%d", count, code)
			}
			if tc.status == 409 && out["error"].(map[string]any)["code"] != "clinic_closed" {
				t.Fatalf("wrong rejected-booking error: %v", out)
			}
		})
	}
}

func TestStaffWeeklyScheduleAllowsOverlappingReservations(t *testing.T) {
	h := setup(t)
	persistWeeklySchedule(t, h)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 12, 11, 0, 0, 0, time.UTC) }
	book := func(start, key string, status int) {
		patient := bookingPatient(t, h, "weekly-"+key)
		h.post("appointments", fmt.Sprintf(`{"patientId":%q,"startAt":%q,"visitType":"consult","priority":"normal","source":"phone"}`, patient, start), key, status)
	}
	book("2026-10-12T14:00:00+03:00", "first", 200)
	book("2026-10-12T14:20:00+03:00", "nonoverlapping", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 12, 11, 20, 0, 0, time.UTC) }
	// The adjacent interval stays reserved; another slot begins at its end.
	book("2026-10-12T14:20:00+03:00", "overlap", 200)
	book("2026-10-12T14:40:00+03:00", "scheduled-end", 200)
}

func TestSplitWorkingDayOffersSlotsOnlyInsideItsPeriods(t *testing.T) {
	h := setup(t)
	persistWeeklySchedule(t, h)
	// Sunday works 14:00-15:00 and 09:00-10:00, stored out of order.
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.weeklyHours',json('[{"day":0,"opens":"14:00","closes":"15:00"},{"day":0,"opens":"09:00","closes":"10:00"}]')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	for _, portal := range []string{"staff", "guardian"} {
		code, out := h.call(portal, "GET", "appointments/slots?day=2026-10-11&visitType=consult", "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		slots := out["data"].([]any)
		if len(slots) != 18 {
			t.Fatalf("%s slots=%d, want 18", portal, len(slots))
		}
		for i, want := range map[int]string{0: "2026-10-11T06:00:00Z", 8: "2026-10-11T06:40:00Z", 9: "2026-10-11T11:00:00Z", 17: "2026-10-11T11:40:00Z"} {
			if got := slots[i].(map[string]any)["startAt"]; got != want {
				t.Fatalf("%s slot %d starts %v, want %s", portal, i, got, want)
			}
		}
	}
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-11","visitType":"consult","priority":"normal"}`, "split-day")
	if code != 200 {
		t.Fatal(code, out)
	}
}
