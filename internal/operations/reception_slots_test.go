package operations

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func receptionSlotsRequest(t *testing.T, h *harness, permission, method, path, body string) (int, map[string]any) {
	t.Helper()
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: strings.Split(permission, "|")}))
	if method != http.MethodGet {
		r.Header.Set("Idempotency-Key", "reception-slot-arrival")
	}
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatalf("%s %s returned %d: %s", method, path, w.Code, w.Body.String())
	}
	return w.Code, out
}

func requireReceptionSlots(t *testing.T, h *harness, permission, query string) []any {
	t.Helper()
	status, out := receptionSlotsRequest(t, h, permission, http.MethodGet, "reception/slots?visitType=consult&"+query, "")
	if status != http.StatusOK {
		t.Fatalf("slots returned %d: %v", status, out)
	}
	slots, ok := out["data"].([]any)
	if !ok {
		t.Fatalf("slots response is not an array: %v", out)
	}
	return slots
}

func TestReceptionSlotsQueueManagerCanRegisterReturnedInterval(t *testing.T) {
	for _, permission := range []string{"queue.manage", "visits.manage"} {
		t.Run(permission, func(t *testing.T) {
			h := setup(t)
			permissions, err := json.Marshal([]string{permission, "visits.create"})
			if err != nil {
				t.Fatal(err)
			}
			if _, err = h.db.Exec("UPDATE users SET permissions=? WHERE id='s'", string(permissions)); err != nil {
				t.Fatal(err)
			}
			slots := requireReceptionSlots(t, h, permission, "priority=normal")
			if len(slots) == 0 {
				t.Fatal("queue manager lost available arrival intervals")
			}
			first := slots[0].(map[string]any)
			if first["startAt"] != "2026-10-06T09:00:00Z" || first["endAt"] != "2026-10-06T09:20:00Z" || first["priceMinor"] != float64(10000) {
				t.Fatalf("wrong first configured interval: %v", first)
			}
			for _, raw := range slots {
				for key := range raw.(map[string]any) {
					switch key {
					case "startAt", "endAt", "priceMinor", "visitType", "priority", "capacityReached":
					default:
						t.Fatalf("arrival availability leaked metadata %q", key)
					}
				}
			}
			body := fmt.Sprintf(`{"patientId":"p","visitType":"consult","priority":"normal","slotAt":%q}`, first["startAt"])
			status, out := receptionSlotsRequest(t, h, permission+"|visits.create", http.MethodPost, "visits", body)
			if status != http.StatusOK || out["data"].(map[string]any)["status"] != "waiting" {
				t.Fatalf("returned interval could not register arrival: %d %v", status, out)
			}
			var visits, charges int
			if err := h.db.QueryRow("SELECT COUNT(*) FROM visits").Scan(&visits); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges); err != nil {
				t.Fatal(err)
			}
			if visits != 1 || charges != 0 {
				t.Fatalf("arrival persisted visits=%d charges=%d", visits, charges)
			}
		})
	}
}

func TestReceptionSlotsRequireQueueManagement(t *testing.T) {
	for _, permission := range []string{"queue.read", "appointments.manage", "patients.read"} {
		t.Run(permission, func(t *testing.T) {
			h := setup(t)
			status, out := receptionSlotsRequest(t, h, permission, http.MethodGet, "reception/slots?visitType=consult", "")
			if status != http.StatusForbidden || out["error"].(map[string]any)["code"] != "forbidden" {
				t.Fatalf("unauthorized reception availability: %d %v", status, out)
			}
		})
	}
	h := setup(t)
	status, out := receptionSlotsRequest(t, h, "queue.manage", http.MethodGet, "appointments/slots?day=2026-10-06&visitType=consult", "")
	if status != http.StatusForbidden {
		t.Fatalf("queue permission granted appointment availability: %d %v", status, out)
	}
	status, out = receptionSlotsRequest(t, h, "appointments.manage", http.MethodGet, "appointments/slots?day=2026-10-06&visitType=consult", "")
	if status != http.StatusOK {
		t.Fatalf("appointment permission lost its availability: %d %v", status, out)
	}
}

func TestReceptionSlotsUseServerCairoDay(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, "")
	// The server's Cairo day is already October 7 while UTC is October 6.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 22, 0, 0, 0, time.UTC) }
	for _, query := range []string{"", "day=2026-10-06", "day=2026-10-08", "day=invalid", "day=2026-10-06&day=2026-10-08"} {
		t.Run(query, func(t *testing.T) {
			slots := requireReceptionSlots(t, h, "queue.manage", query)
			if len(slots) == 0 || slots[0].(map[string]any)["startAt"] != "2026-10-06T22:00:00Z" {
				t.Fatalf("caller date displaced current Cairo intervals: %v", slots)
			}
			for _, slot := range slots {
				start := slot.(map[string]any)["startAt"].(string)
				if start < "2026-10-06T22:00:00Z" || start > "2026-10-07T20:35:00Z" {
					t.Fatalf("interval outside server Cairo day: %v", slot)
				}
			}
		})
	}
}

func TestReceptionSlotsEmptyWithoutValidCurrentDayInterval(t *testing.T) {
	for _, name := range []string{"closed weekday", "after closing", "remaining interval too short"} {
		t.Run(name, func(t *testing.T) {
			h := setup(t)
			switch name {
			case "closed weekday":
				persistWeeklySchedule(t, h)
			case "after closing":
				h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 18, 0, 0, 0, time.UTC) }
			case "remaining interval too short":
				h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 16, 45, 0, 0, time.UTC) }
			}
			if slots := requireReceptionSlots(t, h, "queue.manage", "day=2026-10-12"); len(slots) != 0 {
				t.Fatalf("unavailable clinic day produced intervals: %v", slots)
			}
		})
	}
}

func TestReceptionSlotsPreserveStaffCapacityMarker(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":0,"urgent":1}]`)
	for _, priority := range []string{"normal", "urgent"} {
		slots := requireReceptionSlots(t, h, "queue.manage", "priority="+priority)
		if len(slots) == 0 {
			t.Fatalf("count cap hid staff %s intervals", priority)
		}
		for _, slot := range slots {
			if (slot.(map[string]any)["capacityReached"] == true) != (priority == "normal") {
				t.Fatalf("wrong %s capacity marker: %v", priority, slot)
			}
		}
	}
}

func TestReceptionSlotsRequireWholeVisitBefore2359Closing(t *testing.T) {
	for _, tc := range []struct {
		name         string
		duration     int
		hour, minute int
		second       int
		wantStart    string
		wantEnd      string
	}{
		{"last 55 minute interval is still available at 2300", 55, 20, 0, 0, "2026-10-15T20:00:00Z", "2026-10-15T20:55:00Z"},
		{"2305 plus 55 minutes passes 2359 closing", 55, 20, 4, 33, "", ""},
		{"2305 plus 54 minutes ends exactly at 2359", 54, 20, 4, 33, "2026-10-15T20:05:00Z", "2026-10-15T20:59:00Z"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			raw := fmt.Sprintf(`{"weeklyHours":[{"day":4,"opens":"09:00","closes":"23:59"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":%d,"priceMinor":10000,"enabled":true}]}`, tc.duration)
			if _, err := h.db.Exec("UPDATE settings SET value=? WHERE key='schedule'", raw); err != nil {
				t.Fatal(err)
			}
			h.e.Now = func() time.Time { return time.Date(2026, 10, 15, tc.hour, tc.minute, tc.second, 0, time.UTC) }
			slots := requireReceptionSlots(t, h, "queue.manage", "priority=normal")
			if tc.wantStart == "" {
				if len(slots) != 0 {
					t.Fatalf("55 minute visit cannot fit before closing from the next grid time: %v", slots)
				}
				return
			}
			if len(slots) != 1 {
				t.Fatalf("expected the last full interval, got %v", slots)
			}
			slot := slots[0].(map[string]any)
			if slot["startAt"] != tc.wantStart || slot["endAt"] != tc.wantEnd {
				t.Fatalf("wrong closing interval: %v", slot)
			}
		})
	}
}
