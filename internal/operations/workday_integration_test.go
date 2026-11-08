package operations

import (
	"fmt"
	"testing"
	"time"
)

func setWorkdayClock(t *testing.T, h *harness, at string) {
	t.Helper()
	now, err := time.Parse(time.RFC3339, at)
	if err != nil {
		t.Fatal(err)
	}
	h.e.Now = func() time.Time { return now }
}

func enableNoonWorkday(t *testing.T, h *harness) {
	t.Helper()
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
}

func TestChangedVisitCutoffRemovesVisitsFromWaitingAndKeepsHistory(t *testing.T) {
	h := setup(t)
	setWorkdayClock(t, h, "2026-10-24T22:40:00+03:00")
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"closesAt":"04:14","closesNextDay":true}')),version=version+1 WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	seedReceptionVisit(t, h, "cutoff-waiting", "p", "waiting", "2026-10-24T19:35:00Z", 1)
	if day := receptionData(t, h, "?attendedOnly=true", "*"); len(day["rows"].([]any)) != 1 {
		t.Fatal(day)
	}
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"closesAt":"22:45","closesNextDay":false}')),version=version+1 WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	day := receptionData(t, h, "?attendedOnly=true", "*")
	if day["nextDayAt"] != "2026-10-24T19:45:00Z" {
		t.Fatal("reception retained old cutoff", day)
	}
	setWorkdayClock(t, h, "2026-10-24T22:45:00+03:00")
	day = receptionData(t, h, "?attendedOnly=true", "*")
	if len(day["rows"].([]any)) != 0 {
		t.Fatal("expired visit remains in waiting", day)
	}
	code, out := h.call("staff", "GET", "visits?id=cutoff-waiting", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	visit := out["data"].([]any)[0].(map[string]any)
	if visit["lifecycle"] != "closed" || visit["status"] != "waiting" {
		t.Fatal("closure lost history or rewrote last operational state", visit)
	}
}

func TestDashboardExposesActiveWorkdayClockForHomeBookings(t *testing.T) {
	h := setup(t)
	enableNoonWorkday(t, h)
	for _, tc := range []struct{ now, day, next string }{
		{"2026-10-23T13:00:00+03:00", "2026-10-23", "2026-10-24T09:00:00Z"},
		{"2026-10-24T00:30:00+03:00", "2026-10-23", "2026-10-24T09:00:00Z"},
		{"2026-10-24T12:00:00+03:00", "2026-10-24", "2026-10-25T09:00:00Z"},
	} {
		setWorkdayClock(t, h, tc.now)
		code, response := h.call("staff", "GET", "dashboard", "", "")
		if code != 200 {
			t.Fatal(code, response)
		}
		data := response["data"].(map[string]any)
		serverNow, err := time.Parse(time.RFC3339, fmt.Sprint(data["serverNow"]))
		if err != nil || !serverNow.Equal(h.e.Now()) || data["day"] != tc.day || data["nextDayAt"] != tc.next {
			t.Fatal("dashboard did not preserve the current clinic workday clock", data, err)
		}
	}
}

func TestConfiguredWorkdayKeepsAllStatusesUntilNextNoon(t *testing.T) {
	h := setup(t)
	setWorkdayClock(t, h, "2026-10-22T13:00:00+03:00")
	enableNoonWorkday(t, h)
	states := []string{"waiting", "in_room", "post_consultation", "cancelled"}
	for i, status := range states {
		seedReceptionVisit(t, h, status, "p", status, "2026-10-22T10:00:00Z", i+1)
	}
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','in_room','2026-10-22T10:30:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	for _, at := range []string{"2026-10-22T23:00:00+03:00", "2026-10-23T00:30:00+03:00", "2026-10-23T11:59:59+03:00"} {
		setWorkdayClock(t, h, at)
		day := receptionData(t, h, "?attendedOnly=true", "*")
		if day["day"] != "2026-10-22" || day["nextDayAt"] != "2026-10-23T09:00:00Z" || len(day["rows"].([]any)) != 4 || len(day["rooms"].([]any)) != 1 {
			t.Fatalf("at %s: %v", at, day)
		}
	}
	setWorkdayClock(t, h, "2026-10-23T12:00:00+03:00")
	day := receptionData(t, h, "?attendedOnly=true", "*")
	if day["day"] != "2026-10-23" || len(day["rows"].([]any)) != 0 || len(day["rooms"].([]any)) != 0 {
		t.Fatal("old visits remain operational", day)
	}
	for _, status := range states {
		code, out := h.call("staff", "GET", "visits?id="+status, "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		visit := out["data"].([]any)[0].(map[string]any)
		if visit["status"] != status || visit["lifecycle"] != "closed" || visit["closedAt"] != "2026-10-23T09:00:00Z" {
			t.Fatal("history lost last state/closure", visit)
		}
		if status == "in_room" {
			sessions := visit["roomSessions"].([]any)
			if len(sessions) != 1 || sessions[0].(map[string]any)["exitedAt"] != visit["closedAt"] {
				t.Fatal("automatic room exit must equal the saved visit closure time", visit)
			}
		}
	}
	code, out := h.call("staff", "GET", "visits?status=in_room", "", "")
	if code != 200 || len(out["data"].([]any)) != 0 {
		t.Fatal("doctor rooms retained closed visit", code, out)
	}
	code, out = h.call("staff", "GET", "dashboard", "", "")
	if code != 200 || out["data"].(map[string]any)["waiting"] != float64(0) || out["data"].(map[string]any)["inRoom"] != float64(0) {
		t.Fatal("dashboard counted closed visits", code, out)
	}
}

func TestWorkdayRoomExitRemainsOpenAndArrivalAfterMidnightUsesOperatingDate(t *testing.T) {
	h := setup(t)
	setWorkdayClock(t, h, "2026-10-22T13:00:00+03:00")
	enableNoonWorkday(t, h)
	visit := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "arrive-day", 200)["data"].(map[string]any)
	id := visit["id"].(string)
	if _, err := h.db.Exec(`UPDATE visits SET status='in_room' WHERE id=?; INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room',?,'2026-10-22T10:30:00Z','s')`, id, id); err != nil {
		t.Fatal(err)
	}
	exited := h.post("visits/"+id+"/room-exit", `{"version":1}`, "exit-day", 200)["data"].(map[string]any)
	if exited["status"] != "post_consultation" || exited["lifecycle"] != "open" {
		t.Fatal("room exit closed visit", exited)
	}
	setWorkdayClock(t, h, "2026-10-23T01:00:00+03:00")
	other := h.post("visits", `{"patientId":"q","visitType":"consult","priority":"normal"}`, "arrive-night", 200)["data"].(map[string]any)
	var day string
	if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id=?`, other["id"]).Scan(&day); err != nil || day != "2026-10-22" {
		t.Fatal("midnight changed operating day", day, err)
	}
	setWorkdayClock(t, h, "2026-10-23T12:00:00+03:00")
	// The former day's closed visits must neither block a new registration on
	// another civil date nor reserve positions in the new queue. Patient q's
	// after-midnight booking already occupies today's civil date, so use p.
	newVisit := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "arrive-next", 200)["data"].(map[string]any)
	if newVisit["queueOrder"] != float64(1) {
		t.Fatal("old queue reserved a position", newVisit)
	}
	for i, action := range []string{"room-entry", "room-exit", "restore", "cancel"} {
		body := `{"version":2}`
		if action == "cancel" {
			body = `{"version":2,"reason":"stale screen"}`
		}
		code, out := h.call("staff", "POST", "visits/"+id+"/"+action, body, fmt.Sprintf("closed-%d", i))
		if code != 409 || out["error"].(map[string]any)["code"] != "visit_closed" {
			t.Fatal("closed operational action accepted", action, code, out)
		}
	}
}

func TestWorkdayArrivalUsesOneCommandInstantAcrossNoon(t *testing.T) {
	h := setup(t)
	setWorkdayClock(t, h, "2026-10-22T13:00:00+03:00")
	enableNoonWorkday(t, h)
	if err := h.e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	before := time.Date(2026, 10, 23, 8, 59, 59, 999000000, time.UTC)
	invocations := 0
	h.e.Now = func() time.Time {
		invocations++
		if invocations == 1 {
			return before
		}
		return before.Add(time.Second)
	}
	visit := h.post("visits", `{"patientId":"q","visitType":"consult","priority":"normal"}`, "boundary-arrival", 200)["data"].(map[string]any)
	if visit["arrivedAt"] != before.Format(time.RFC3339Nano) {
		t.Fatal("arrival used a later clock sample", visit)
	}
	var day string
	if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id=?`, visit["id"]).Scan(&day); err != nil || day != "2026-10-22" {
		t.Fatal("arrival used a different operating instant", day, err)
	}
	current := receptionData(t, h, "?attendedOnly=true", "*")
	if current["day"] != "2026-10-23" || len(current["rows"].([]any)) != 0 {
		t.Fatal("after-boundary read did not close pre-boundary arrival", current)
	}
}
