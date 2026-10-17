package operations

import (
	"fmt"
	"testing"
	"time"
)

func TestReceptionAttendedOnlyFiltersBookingsBeforeCountsAndPagination(t *testing.T) {
	h := setup(t)
	booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book-p")
	booking(t, h, "q", "2026-10-06T14:00:00+03:00", "book-q")
	seedReceptionVisit(t, h, "waiting-p", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedReceptionVisit(t, h, "waiting-q", "q", "waiting", "2026-10-06T08:30:00Z", 2)
	legacy := receptionData(t, h, "", "queue.read")
	if len(legacy["rows"].([]any)) != 4 || legacy["counts"].(map[string]any)["expected"] != float64(2) {
		t.Fatal("legacy day projection changed", legacy)
	}
	for offset := 0; offset < 3; offset++ {
		data := receptionData(t, h, fmt.Sprintf("?attendedOnly=true&limit=1&offset=%d&sort=name", offset), "queue.read")
		if data["counts"].(map[string]any)["expected"] != float64(0) || data["counts"].(map[string]any)["waiting"] != float64(2) || data["hasMore"] != (offset == 0) {
			t.Fatal("bookings changed attended page/counts", data)
		}
		rows := data["rows"].([]any)
		if len(rows) != 1 && offset < 2 || len(rows) != 0 && offset == 2 {
			t.Fatal("attended pagination was applied after dropping bookings", data)
		}
		for _, value := range rows {
			if value.(map[string]any)["kind"] != "visit" {
				t.Fatal("unattended booking entered waiting workspace", value)
			}
		}
	}
	if code, out := receptionGET(t, h, "?attendedOnly=unknown", "queue.read"); code != 400 {
		t.Fatal("invalid attended-only filter accepted", code, out)
	}
}

func TestReceptionAttendanceMovesBookingOnlyAfterExplicitCommand(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-07T13:00:00+03:00", "tomorrow-booking")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	before := receptionData(t, h, "?attendedOnly=true", "queue.read")
	if len(before["rows"].([]any)) != 0 || before["counts"].(map[string]any)["expected"] != float64(0) {
		t.Fatal("midnight moved a booking into the waiting workspace", before)
	}
	code, active := h.call("staff", "GET", "appointments?day=2026-10-07&status=scheduled", "", "")
	if code != 200 || len(active["data"].([]any)) != 1 {
		t.Fatal("unattended booking was not retained", code, active)
	}
	noAttendance(t, h)
	body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, id)
	first := h.post("visits", body, "explicit-attendance", 200)["data"].(map[string]any)
	after := receptionData(t, h, "?attendedOnly=true", "queue.read")
	if len(after["rows"].([]any)) != 1 || after["rows"].([]any)[0].(map[string]any)["visitId"] != first["id"] {
		t.Fatal("explicit attendance did not enter waiting", after)
	}
	code, active = h.call("staff", "GET", "appointments?day=2026-10-07&status=scheduled", "", "")
	if code != 200 || len(active["data"].([]any)) != 0 {
		t.Fatal("attended booking remained in the active booking list", code, active)
	}
	code, history := h.call("staff", "GET", "appointments?day=2026-10-07&status=all", "", "")
	if code != 200 || len(history["data"].([]any)) != 1 || history["data"].([]any)[0].(map[string]any)["visitId"] != first["id"] {
		t.Fatal("arrival discarded booking history", code, history)
	}
	h.post("visits", body, "explicit-attendance", 200)
	for table, want := range map[string]int{"visits": 1, "charges": 0} {
		var count int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != want {
			t.Fatal("attendance replay duplicated registration", table, count, err)
		}
	}
}

func TestReceptionScheduledBookingsFilterInactiveBeforePagination(t *testing.T) {
	h := setup(t)
	for i, status := range []string{"cancelled", "no_show", "scheduled"} {
		seedFilterAppointment(t, h, fmt.Sprintf("booking-%d", i), "p", fmt.Sprintf("2026-10-06T%02d:00:00Z", 10+i), "normal", "phone", status, "2026-10-06T08:00:00Z")
	}
	code, out := h.call("staff", "GET", "appointments?day=2026-10-06&status=scheduled&limit=1", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "booking-2" {
		t.Fatal("inactive bookings consumed the active page", code, out)
	}
	code, out = h.call("staff", "GET", "appointments?day=2026-10-06&status=all", "", "")
	if code != 200 || len(out["data"].([]any)) != 3 {
		t.Fatal("active filter removed historical bookings", code, out)
	}
}

func TestReceptionScheduledBookingViewCanBeSavedWithoutChangingQueueFilters(t *testing.T) {
	h := setup(t)
	body := `{"version":0,"layout":"split","queueShare":55,"density":"comfortable","columns":["name"],"views":[{"id":"active-bookings","name":"Active bookings","panel":"appointments","sort":"slot","filters":{"status":"scheduled"}}]}`
	code, out := h.call("staff", "PUT", "reception/preferences", body, "active-booking-view")
	if code != 200 {
		t.Fatal("active booking view could not be saved", code, out)
	}
	if code, out = receptionGET(t, h, "?status=scheduled", "queue.read"); code != 400 {
		t.Fatal("booking-only status was accepted as a queue filter", code, out)
	}
}
