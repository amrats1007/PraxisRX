package operations

import (
	"context"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func dailyBookingBody(day string, order int) string {
	rank := ""
	if order > 0 {
		rank = fmt.Sprintf(`,"bookingOrder":%d`, order)
	}
	return fmt.Sprintf(`{"patientId":"p","day":%q%s,"visitType":"consult","priority":"normal","source":"phone"}`, day, rank)
}

func dailyBooking(t *testing.T, h *harness, day string, order int, key string) map[string]any {
	t.Helper()
	return h.post("appointments", dailyBookingBody(day, order), key, 200)["data"].(map[string]any)
}

func checkPosition(t *testing.T, h *harness, id, day string, rank, version int64, active bool) {
	t.Helper()
	var gotDay string
	var gotRank, gotVersion int64
	var gotActive bool
	if err := h.db.QueryRow(`SELECT bp.booking_day,bp.booking_order,a.version,bp.active FROM appointments a JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.id=?`, id).Scan(&gotDay, &gotRank, &gotVersion, &gotActive); err != nil || gotDay != day || gotRank != rank || gotVersion != version || gotActive != active {
		t.Fatal(id, gotDay, gotRank, gotVersion, gotActive, err)
	}
}

func dailyEditBody(day string, rank *int64, version int64) string {
	body := map[string]any{"version": version, "day": day, "visitType": "consult", "priority": "normal", "source": "phone", "notes": "edited", "reason": "Requested change"}
	if rank != nil {
		body["bookingOrder"] = *rank
	}
	return core.JSON(body)
}

func TestDailyBookingInsertionEditDayMoveAndCancelAreAtomic(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	b := dailyBooking(t, h, "2026-10-06", 0, "b")["id"].(string)
	c := dailyBooking(t, h, "2026-10-06", 1, "c")["id"].(string)
	checkPosition(t, h, c, "2026-10-06", 1, 1, true)
	checkPosition(t, h, a, "2026-10-06", 2, 2, true)
	checkPosition(t, h, b, "2026-10-06", 3, 2, true)
	code, out := h.call("staff", "PUT", "appointments/"+a, dailyEditBody("2026-10-06", nil, 2), "same-day-edit")
	if code != 200 || out["data"].(map[string]any)["bookingOrder"] != float64(2) {
		t.Fatal(code, out)
	}
	checkPosition(t, h, b, "2026-10-06", 3, 2, true)
	rank := int64(1)
	code, out = h.call("staff", "PUT", "appointments/"+b, dailyEditBody("2026-10-06", &rank, 2), "move-first")
	if code != 200 {
		t.Fatal(code, out)
	}
	checkPosition(t, h, b, "2026-10-06", 1, 3, true)
	checkPosition(t, h, c, "2026-10-06", 2, 2, true)
	checkPosition(t, h, a, "2026-10-06", 3, 4, true)
	code, out = h.call("staff", "PUT", "appointments/"+b, dailyEditBody("2026-10-07", nil, 3), "move-day")
	if code != 200 {
		t.Fatal(code, out)
	}
	checkPosition(t, h, b, "2026-10-07", 1, 4, true)
	checkPosition(t, h, c, "2026-10-06", 2, 2, true)
	h.post("appointments/"+c+"/cancel", `{"version":2,"reason":"Cannot attend"}`, "cancel", 200)
	checkPosition(t, h, c, "2026-10-06", 2, 3, false)
	checkPosition(t, h, a, "2026-10-06", 1, 5, true)
	next := dailyBooking(t, h, "2026-10-06", 0, "next")
	if next["bookingOrder"] != float64(2) {
		t.Fatal("next booking did not follow the compacted positions", next)
	}
	noAttendance(t, h)
}

func TestDailyBookingDayReadersPagingDSTAndSummaryUseCairo(t *testing.T) {
	for _, day := range []string{"2026-04-24", "2026-10-30", "2026-10-06"} {
		t.Run(day, func(t *testing.T) {
			h := setup(t)
			loc, _ := time.LoadLocation("Africa/Cairo")
			noon, err := time.ParseInLocation("2006-01-02 15:04", day+" 12:00", loc)
			if err != nil {
				t.Fatal(err)
			}
			h.e.Now = func() time.Time { return noon }
			ids := []string{}
			for i := 0; i < 3; i++ {
				ids = append(ids, dailyBooking(t, h, day, 0, fmt.Sprint(i))["id"].(string))
			}
			dailyBooking(t, h, "2027-01-01", 0, "other-day")
			for _, sort := range []string{"queue", "slot", ""} {
				path := "appointments?day=" + day + "&status=scheduled&sort=" + sort + "&limit=1&offset=1"
				code, out := h.call("staff", "GET", path, "", "")
				if code != 200 || len(out["data"].([]any)) != 1 {
					t.Fatal(code, out)
				}
				got := out["data"].([]any)[0].(map[string]any)
				if got["id"] != ids[1] || got["bookingOrder"] != float64(2) || got["startAt"] != "" {
					t.Fatal(got)
				}
			}
			code, out := h.call("staff", "GET", "appointments?day="+day, "", "")
			if code != 200 || len(out["data"].([]any)) != 3 {
				t.Fatal(code, out)
			}
			data := receptionData(t, h, "", "queue.read")
			if data["counts"].(map[string]any)["expected"] != float64(3) {
				t.Fatal(data)
			}
			for _, item := range data["rows"].([]any) {
				row := item.(map[string]any)
				if row["bookingDay"] != day || row["slotAt"] != "" {
					t.Fatal(row)
				}
			}
			code, out = h.call("staff", "GET", "reception/booking-position", "", "")
			if code != 200 || out["data"].(map[string]any)["day"] != day || out["data"].(map[string]any)["nextBookingOrder"] != float64(4) {
				t.Fatal(code, out)
			}
			code, out = h.call("staff", "GET", "appointments?day="+day+"&status=scheduled&fromTime=00:00&toTime=23:59", "", "")
			if code != 200 || len(out["data"].([]any)) != 0 {
				t.Fatal("day order was treated as a clock", code, out)
			}
			code, out = h.call("staff", "GET", "dashboard", "", "")
			if code != 200 || out["data"].(map[string]any)["appointmentsToday"] != float64(3) {
				t.Fatal(code, out)
			}
		})
	}
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 5, 22, 30, 0, 0, time.UTC) }
	code, out := h.call("staff", "GET", "reception/booking-position", "", "")
	if code != 200 || out["data"].(map[string]any)["day"] != "2026-10-06" {
		t.Fatal("used UTC/client day", code, out)
	}
}

func TestDailyBookingAttendanceKeepsPositionAndUsesArrivalForWaiting(t *testing.T) {
	h := setup(t)
	direct := h.post("visits", `{"patientId":"q","visitType":"consult","priority":"normal"}`, "direct", 200)["data"].(map[string]any)
	daily := dailyBooking(t, h, "2026-10-06", 12, "daily")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC) }
	body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, daily["id"])
	visit := h.post("visits", body, "arrive", 200)["data"].(map[string]any)
	if visit["slotAt"] != "" || visit["arrivedAt"] != "2026-10-06T10:00:00Z" || visit["bookingOrder"] != float64(12) || visit["queueOrder"] != float64(2) || visit["registrationOrigin"] != "booking" {
		t.Fatal(visit)
	}
	code, preparation := h.call("staff", "GET", "reception/visits/"+visit["id"].(string)+"/preparation", "", "")
	if code != 200 || preparation["data"].(map[string]any)["visit"].(map[string]any)["bookingOrder"] != float64(12) {
		t.Fatal(code, preparation)
	}
	var notes string
	h.db.QueryRow(`SELECT notes FROM appointments WHERE id=?`, daily["id"]).Scan(&notes)
	if strings.Contains(notes, "Late attendance") {
		t.Fatal("fabricated timed lateness", notes)
	}
	h.post("visits", body, "arrive", 200)
	checkPosition(t, h, daily["id"].(string), "2026-10-06", 12, 2, false)
	data := receptionData(t, h, "?attendedOnly=true", "queue.read")
	list := data["rows"].([]any)
	if len(list) != 2 || list[0].(map[string]any)["visitId"] != direct["id"] || list[1].(map[string]any)["bookingOrder"] != float64(12) {
		t.Fatal(data)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	data = receptionData(t, h, "?status=previous&attendedOnly=true", "queue.read")
	if len(data["rows"].([]any)) != 2 {
		t.Fatal(data)
	}
	if _, err := h.db.Exec(`UPDATE visits SET status='in_room' WHERE id=?`, visit["id"]); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room',?,'2026-10-07T09:00:00Z','s')`, visit["id"]); err != nil {
		t.Fatal(err)
	}
	data = receptionData(t, h, "?search=unmatched", "queue.read")
	if data["room"].(map[string]any)["bookingDay"] != "2026-10-06" || data["room"].(map[string]any)["bookingOrder"] != float64(12) {
		t.Fatal(data)
	}
}

func TestDailyBookingNoShowAndVisitCancellationPositionLifecycle(t *testing.T) {
	h := setup(t)
	daily := dailyBooking(t, h, "2026-10-06", 0, "daily")
	id := daily["id"].(string)
	h.post("appointments/"+id+"/no-show", `{"version":1,"reason":"Absent"}`, "no-show", 200)
	checkPosition(t, h, id, "2026-10-06", 1, 2, true)
	visit := arrival(t, h, "p", id, "arrive")
	if visit["bookingOrder"] != float64(1) {
		t.Fatal(visit)
	}
	h.post("visits/"+visit["id"].(string)+"/cancel", fmt.Sprintf(`{"version":%v,"reason":"Leave clinic"}`, visit["version"]), "cancel-visit", 200)
	checkPosition(t, h, id, "2026-10-06", 1, 4, false)
}

func reorderBody(target string, version, targetVersion int64, placement string) string {
	return core.JSON(map[string]any{"version": version, "targetAppointmentId": target, "targetVersion": targetVersion, "day": "2026-10-06", "placement": placement, "reason": "Patient requested a different order"})
}

func TestDailyBookingReorderPreservesTermsAndReplay(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	b := dailyBooking(t, h, "2026-10-06", 0, "b")["id"].(string)
	c := dailyBooking(t, h, "2026-10-06", 0, "c")["id"].(string)
	h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].priceMinor',90000)`)
	body := reorderBody(a, 1, 1, "before")
	code, out := h.call("staff", "POST", "appointments/"+c+"/reorder", body, "reorder")
	if code != 200 || len(out["data"].(map[string]any)["appointments"].([]any)) != 3 {
		t.Fatal(code, out)
	}
	checkPosition(t, h, c, "2026-10-06", 1, 2, true)
	checkPosition(t, h, a, "2026-10-06", 2, 2, true)
	checkPosition(t, h, b, "2026-10-06", 3, 2, true)
	for _, item := range out["data"].(map[string]any)["appointments"].([]any) {
		row := item.(map[string]any)
		if row["priceMinor"] != float64(10000) || row["startAt"] != "" || row["endAt"] != "" {
			t.Fatal("reorder changed saved terms", row)
		}
	}
	code, replay := h.call("staff", "POST", "appointments/"+c+"/reorder", body, "reorder")
	if code != 200 || !reflect.DeepEqual(out, replay) {
		t.Fatal("replay changed confirmed response", code, replay)
	}
	for query, want := range map[string]int{`SELECT COUNT(*) FROM commands WHERE action='appointment.reorder'`: 1, `SELECT COUNT(*) FROM outbox WHERE action='appointment.reorder'`: 1, `SELECT COUNT(*) FROM outbox WHERE action='appointment.update'`: 2, `SELECT COUNT(*) FROM visits`: 0, `SELECT COUNT(*) FROM charges`: 0} {
		var n int
		if err := h.db.QueryRow(query).Scan(&n); err != nil || n != want {
			t.Fatal(query, n, err)
		}
	}
	code, out = h.call("staff", "POST", "appointments/"+c+"/reorder", reorderBody(a, 2, 2, "after"), "reorder")
	if code != 409 || out["error"].(map[string]any)["code"] != "idempotency_conflict" {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "appointments/"+c+"/reorder", reorderBody(b, 2, 2, "after"), "reorder-after")
	if code != 200 {
		t.Fatal(code, out)
	}
	checkPosition(t, h, c, "2026-10-06", 3, 3, true)
	checkPosition(t, h, a, "2026-10-06", 1, 3, true)
	checkPosition(t, h, b, "2026-10-06", 2, 3, true)
}

func TestDailyBookingReorderRejectsStaleUnavailableMixedAndRollsBack(t *testing.T) {
	for _, tc := range []struct {
		name, change string
		version      int64
	}{
		{"stale source", "", 2}, {"cancelled target", `UPDATE appointments SET status='cancelled' WHERE id=?`, 1}, {"attended target", `UPDATE appointments SET arrived_at='2026-10-06T09:00:00Z' WHERE id=?`, 1}, {"different day", `UPDATE appointment_booking_positions SET booking_day='2026-10-07' WHERE appointment_id=?`, 1}, {"unpositioned", `DELETE FROM appointment_booking_positions WHERE appointment_id=?`, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
			b := dailyBooking(t, h, "2026-10-06", 0, "b")["id"].(string)
			if tc.change != "" {
				if _, err := h.db.Exec(tc.change, b); err != nil {
					t.Fatal(err)
				}
			}
			before, _ := rows(context.Background(), h.db, `SELECT a.id,a.version,bp.* FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id ORDER BY a.id`)
			code, out := h.call("staff", "POST", "appointments/"+a+"/reorder", reorderBody(b, tc.version, 1, "after"), "reject")
			after, _ := rows(context.Background(), h.db, `SELECT a.id,a.version,bp.* FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id ORDER BY a.id`)
			if code != 409 || !reflect.DeepEqual(before, after) {
				t.Fatal(code, out, before, after)
			}
		})
	}
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	b := dailyBooking(t, h, "2026-10-06", 0, "b")["id"].(string)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_position_history BEFORE INSERT ON registry_history BEGIN SELECT RAISE(ABORT,'test failure'); END`); err != nil {
		t.Fatal(err)
	}
	code, _ := h.call("staff", "POST", "appointments/"+b+"/reorder", reorderBody(a, 1, 1, "before"), "rollback")
	if code < 400 {
		t.Fatal(code)
	}
	checkPosition(t, h, a, "2026-10-06", 1, 1, true)
	checkPosition(t, h, b, "2026-10-06", 2, 1, true)
}

func TestDailyBookingValidationAndCurrentPermissionProjection(t *testing.T) {
	for _, addition := range []string{`,"startAt":"2026-10-06T12:00:00Z"`, `,"bookingOrder":0`, `,"bookingOrder":-1`, `,"bookingOrder":100001`, `,"bookingOrder":1.5`, `,"bookingOrder":"2"`} {
		t.Run(addition, func(t *testing.T) {
			h := setup(t)
			body := strings.TrimSuffix(dailyBookingBody("2026-10-06", 0), "}") + addition + "}"
			code, out := h.call("staff", "POST", "appointments", body, "bad")
			if code != 400 {
				t.Fatal(code, out)
			}
			noAttendance(t, h)
		})
	}
	for _, day := range []string{"2026-02-30", "not-a-day", "2026-10-06T00:00:00Z"} {
		h := setup(t)
		code, out := h.call("staff", "POST", "appointments", dailyBookingBody(day, 0), "bad")
		if code != 400 {
			t.Fatal(code, out)
		}
	}
	for _, body := range []string{
		`{"patientId":"p","startAt":"2026-10-06T12:00:00Z","bookingOrder":1,"visitType":"consult","priority":"normal","source":"phone"}`,
		`{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":""}`,
	} {
		h := setup(t)
		code, out := h.call("staff", "POST", "appointments", body, "invalid")
		if code != 400 {
			t.Fatal(code, out)
		}
	}
	{
		h := setup(t)
		body := strings.TrimSuffix(dailyBookingBody("2026-10-06", 0), "}") + `,"bookingOrder":null}`
		code, out := h.call("staff", "POST", "appointments", body, "nullable-order")
		if code != 200 || out["data"].(map[string]any)["bookingOrder"] != float64(1) {
			t.Fatal(code, out)
		}
	}
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	b := dailyBooking(t, h, "2026-10-06", 0, "b")["id"].(string)
	body := reorderBody(a, 1, 1, "before")
	code, _ := h.call("staff", "POST", "appointments/"+b+"/reorder", body, "reorder")
	if code != 200 {
		t.Fatal(code)
	}
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"appointments.manage"}}
	h.db.Exec(`UPDATE users SET permissions='["appointments.manage"]' WHERE id='s'`)
	code, out := bookingCallAs(h, actor, "POST", "appointments/"+b+"/reorder", body, "reorder")
	if code != 200 {
		t.Fatal(code, out)
	}
	for _, item := range out["data"].(map[string]any)["appointments"].([]any) {
		if _, leaked := item.(map[string]any)["priceMinor"]; leaked {
			t.Fatal("cached quote leaked", out)
		}
	}
	h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`)
	code, out = bookingCallAs(h, actor, "POST", "appointments/"+b+"/reorder", body, "reorder")
	if code != 403 {
		t.Fatal("stale claimed permission replayed", code, out)
	}
	code, out = bookingCallAs(h, core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.read"}}, "GET", "reception/booking-position?day=2026-10-06", "", "")
	if code != 403 {
		t.Fatal(code, out)
	}
}

func TestDailyBookingConcurrentAppendAndStaleMove(t *testing.T) {
	h := setup(t)
	codes := make(chan int, 8)
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "appointments", dailyBookingBody("2026-10-06", 0), fmt.Sprint("concurrent", i))
			codes <- code
		}(i)
	}
	wg.Wait()
	close(codes)
	for code := range codes {
		if code != 200 {
			t.Fatal(code)
		}
	}
	list, err := rows(context.Background(), h.db, `SELECT appointment_id,booking_order FROM appointment_booking_positions ORDER BY booking_order`)
	if err != nil || len(list) != 8 {
		t.Fatal(list, err)
	}
	for i, row := range list {
		if row["bookingOrder"] != int64(i+1) {
			t.Fatal(list)
		}
	}
	codes = make(chan int, 2)
	first, last := list[0]["appointmentId"].(string), list[7]["appointmentId"].(string)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "appointments/"+last+"/reorder", reorderBody(first, 1, 1, "before"), fmt.Sprint("move", i))
			codes <- code
		}(i)
	}
	wg.Wait()
	close(codes)
	wins, conflicts := 0, 0
	for code := range codes {
		if code == 200 {
			wins++
		}
		if code == 409 {
			conflicts++
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatal(wins, conflicts)
	}
}

func TestDailyBookingCountsCapacityAndTimedSwapRemainsSeparate(t *testing.T) {
	h := setup(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	daily := dailyBooking(t, h, "2026-10-06", 0, "day")
	c, err := schedule(context.Background(), h.db)
	if err != nil {
		t.Fatal(err)
	}
	loc, _ := time.LoadLocation("Africa/Cairo")
	cap, err := dailyCapacity(context.Background(), h.db, c, h.e.Now().In(loc), "consult", "normal")
	if err != nil || cap.dailyCount != 1 || !cap.reached() {
		t.Fatal(cap, err)
	}
	timed := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "timed")
	code, out := h.call("staff", "POST", "appointments/"+daily["id"].(string)+"/swap", reorderBody(timed, 1, 1, "before"), "mixed-swap")
	if code != 400 {
		t.Fatal("swap must reject unsupported placement DTO", code, out)
	}
	swap := core.JSON(map[string]any{"version": 1, "targetAppointmentId": timed, "targetVersion": 1, "day": "2026-10-06", "reason": "swap"})
	code, out = h.call("staff", "POST", "appointments/"+daily["id"].(string)+"/swap", swap, "day-swap")
	if code != 409 || out["error"].(map[string]any)["code"] != "timed_appointment_required" {
		t.Fatal(code, out)
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointment_booking_positions WHERE appointment_id=?`, timed).Scan(&count)
	if count != 0 {
		t.Fatal("timed booking received inferred rank", count)
	}
}

func TestDailyBookingConvertedGuardianLinkProjectsCurrentDayAndOriginalReceipt(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	path := "booking-requests/" + request["id"].(string)
	original := h.post(path+"/approve", `{"version":1}`, "approve", 200)
	id := original["data"].(map[string]any)["appointment"].(map[string]any)["id"].(string)
	code, out := h.call("staff", "PUT", "appointments/"+id, dailyEditBody("2026-10-07", nil, 1), "to-day")
	if code != 200 {
		t.Fatal(code, out)
	}
	for _, portal := range []string{"staff", "guardian"} {
		for _, query := range []string{path, "booking-requests?status=approved"} {
			code, out = h.call(portal, "GET", query, "", "")
			if code != 200 {
				t.Fatal(code, out)
			}
			row, ok := out["data"].(map[string]any)
			if !ok {
				row = out["data"].([]any)[0].(map[string]any)
			}
			if row["appointmentBookingDay"] != "2026-10-07" || row["appointmentBookingOrder"] != float64(1) || row["startAt"] != "2026-10-06T10:00:00Z" {
				t.Fatal("current linkage lost day or original submitted time", row)
			}
			if value, present := row["appointmentStartAt"]; present && value != "" {
				t.Fatal("day reservation fabricated an appointment time", row)
			}
		}
	}
	replay := h.post(path+"/approve", `{"version":1}`, "approve", 200)
	if !reflect.DeepEqual(original, replay) {
		t.Fatal("current reader rewrote immutable approval receipt", original, replay)
	}
}

func TestDailyBookingConvertedFollowupLinkAndHistoryProjectCurrentDay(t *testing.T) {
	h, task := taskBookingFixture(t)
	id := taskBookingAppointment(t, h.post("tasks/"+task+"/book", taskBookingBody, "task-book", 200))
	code, out := h.call("staff", "PUT", "appointments/"+id, dailyEditBody("2026-10-08", nil, 1), "to-day")
	if code != 200 {
		t.Fatal(code, out)
	}
	clinic.New(h.e).Register(h.mux, func(_ string, handler http.HandlerFunc) http.Handler { return handler })
	code, out = h.call("staff", "GET", "tasks?status=completed", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	found := false
	for _, item := range out["data"].([]any) {
		row := item.(map[string]any)
		if row["id"] == task {
			found = true
			link := row["activeAppointment"].(map[string]any)
			if link["bookingDay"] != "2026-10-08" || link["bookingOrder"] != float64(1) || link["startAt"] != "" {
				t.Fatal(link)
			}
		}
	}
	if !found {
		t.Fatal("linked task missing", out)
	}
	code, out = h.call("staff", "GET", "tasks/"+task+"/history", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	found = false
	for _, item := range out["data"].([]any) {
		row := item.(map[string]any)
		if row["appointmentId"] == id {
			found = true
			if row["appointmentBookingDay"] != "2026-10-08" || row["appointmentBookingOrder"] != float64(1) || row["appointmentStartAt"] != "" {
				t.Fatal(row)
			}
		}
	}
	if !found {
		t.Fatal("booking history missing", out)
	}
}

func TestDailyBookingCreateAssignsPositionWithoutTime(t *testing.T) {
	h := setup(t)
	booked := h.post("appointments", dailyBookingBody("2026-10-06", 0), "daily", 200)["data"].(map[string]any)
	if booked["bookingDay"] != "2026-10-06" || booked["bookingOrder"] != float64(1) || booked["startAt"] != "" || booked["endAt"] != "" {
		t.Fatal(booked)
	}
	code, summary := h.call("staff", "GET", "reception/booking-position?day=2026-10-06", "", "")
	if code != 200 || summary["data"].(map[string]any)["nextBookingOrder"] != float64(2) {
		t.Fatal(code, summary)
	}
	noAttendance(t, h)
}
