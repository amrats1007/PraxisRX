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

func TestPersistedWeeklyScheduleEnforcesGuardianRequestBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name, start, priority string
		status                int
	}{
		{"Sunday before opening", "2026-10-11T09:00:00+03:00", "normal", 409},
		{"Sunday first slot", "2026-10-11T09:05:00+03:00", "normal", 200},
		{"Sunday ends at closing", "2026-10-11T09:40:00+03:00", "normal", 200},
		{"Sunday ends after closing", "2026-10-11T09:45:00+03:00", "normal", 409},
		{"Monday uses afternoon opening", "2026-10-12T09:05:00+03:00", "normal", 409},
		{"Monday at opening", "2026-10-12T14:00:00+03:00", "normal", 200},
		{"Monday ends at closing", "2026-10-12T14:40:00+03:00", "normal", 200},
		{"Monday ends after closing", "2026-10-12T14:45:00+03:00", "normal", 409},
		{"Monday urgent ends at closing", "2026-10-12T14:40:00+03:00", "urgent", 200},
		{"Monday urgent ends after closing", "2026-10-12T14:45:00+03:00", "urgent", 409},
		{"Tuesday is closed", "2026-10-13T14:00:00+03:00", "normal", 409},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			persistWeeklySchedule(t, h)
			input, err := json.Marshal(map[string]string{"patientId": "p", "startAt": tc.start, "visitType": "consult", "priority": tc.priority})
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
