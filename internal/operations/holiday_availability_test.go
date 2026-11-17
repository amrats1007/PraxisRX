package operations

import (
	"context"
	"database/sql"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
)

func TestHolidayWorkdayGuardUsesSavedBoundariesAndCalendarChoice(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 23, 30, 0, 0, time.UTC) }
	_, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"startsAt":"12:00","endsAt":"03:00","endsNextDay":true}'),'$.holidayCalendar',json('{"dayBasis":"workday","entries":[{"id":"one","name":"Private holiday","enabled":true,"kind":"date","startDate":"2026-10-07"}]}')),version=version+1 WHERE key='schedule'`)
	if err != nil {
		t.Fatal(err)
	}
	if err = h.e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	s := New(h.e)
	if err = s.requireHolidayNow(t.Context(), h.db, holidays.Attendance); err != nil {
		t.Fatalf("extended Oct 6 workday treated as Oct 7: %v", err)
	}
	_, err = h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday.startsAt','08:00','$.workday.endsAt','22:00','$.workday.endsNextDay',json('false')),version=version+1 WHERE key='schedule'`)
	if err != nil {
		t.Fatal(err)
	}
	if err = h.e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	before, _ := time.Parse(time.RFC3339, "2026-10-07T10:00:00+03:00")
	if err = s.requireHolidayInterval(t.Context(), h.db, holidays.ReceptionBooking, before, before.Add(20*time.Minute)); err != nil {
		t.Fatalf("new definition replaced saved interval: %v", err)
	}
	after, _ := time.Parse(time.RFC3339, "2026-10-07T12:00:00+03:00")
	if err = s.requireHolidayInterval(t.Context(), h.db, holidays.ReceptionBooking, after, after.Add(time.Minute)); err == nil {
		t.Fatal("transition workday holiday was ignored")
	}
	if _, err = h.db.Exec(`UPDATE settings SET value=json_set(value,'$.holidayCalendar.dayBasis','calendar') WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	if err = s.requireHolidayNow(t.Context(), h.db, holidays.Attendance); err == nil {
		t.Fatal("civil day basis failed to deny October 7")
	}
}

func TestHolidayProjectionUsesSingleCutoffTransition(t *testing.T) {
	for _, tc := range []struct{ before, after, at, day, close string }{
		{`{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false}`, `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-27T12:00:00+03:00", "2026-10-27", "2026-10-28T03:00:00Z"},
		{`{"closesAt":"06:00","closesNextDay":true}`, `{"closesAt":"07:00","closesNextDay":true}`, "2026-10-27T06:00:00+03:00", "2026-10-27", "2026-10-28T04:00:00Z"},
		{`{"closesAt":"22:00","closesNextDay":false}`, `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-26T22:00:00+03:00", "2026-10-27", "2026-10-28T03:00:00Z"},
	} {
		t.Run(tc.at, func(t *testing.T) {
			h := setup(t)
			setWorkdayClock(t, h, "2026-10-26T13:00:00+03:00")
			if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json(?),'$.holidayCalendar',json('{"dayBasis":"workday","entries":[{"id":"holiday","name":"Holiday","enabled":true,"kind":"date","startDate":"2026-10-27"}]}')),version=version+1 WHERE key='schedule'`, tc.before); err != nil {
				t.Fatal(err)
			}
			if err := h.e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json(?)),version=version+1 WHERE key='schedule'`, tc.after); err != nil {
				t.Fatal(err)
			}
			c, err := schedule(t.Context(), h.db)
			if err != nil {
				t.Fatal(err)
			}
			at, _ := time.Parse(time.RFC3339, tc.at)
			s := New(h.e)
			day, next, err := s.holidayDayAt(t.Context(), h.db, c, at)
			if err != nil || day != tc.day || core.Time(next) != tc.close {
				t.Fatal(day, next, err)
			}
			if err = s.requireHolidayInterval(t.Context(), h.db, holidays.ReceptionBooking, at, at.Add(time.Minute)); err == nil {
				t.Fatal("transition holiday was ignored")
			}
		})
	}
}

func TestHolidayAvailabilityRedactsGuardianMetadataAndBoundsRange(t *testing.T) {
	h := setup(t)
	setMutationHoliday(t, h, "2026-10-07", "guardianRequest")
	s := New(h.e)
	s.SetGuardianPolicyCheck(func(_ context.Context, _ *sql.Tx, _ string) (bool, error) { return true, nil })
	call := func(portal, query string) *httptest.ResponseRecorder {
		a := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
		if portal == "guardian" {
			a = core.Actor{ID: "g", Portal: "guardian"}
		}
		r := httptest.NewRequest("GET", "/api/v1/"+portal+"/holidays/availability?"+query, nil)
		r = r.WithContext(core.WithActor(r.Context(), a))
		w := httptest.NewRecorder()
		s.holidayAvailability(w, r)
		return w
	}
	w := call("guardian", "from=2026-10-07&to=2026-10-07&action=guardianRequest")
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, private := range []string{"Clinic holiday", "holidayNames", "actions", "receptionBooking", "defaults", "entries"} {
		if strings.Contains(w.Body.String(), private) {
			t.Fatalf("guardian received %s: %s", private, w.Body.String())
		}
	}
	if !strings.Contains(w.Body.String(), `"allowed":true`) {
		t.Fatal(w.Body.String())
	}
	w = call("guardian", "from=2026-10-07&to=2026-10-07&action=attendance")
	if w.Code != 403 {
		t.Fatal("guardian could inspect staff rules", w.Code, w.Body.String())
	}
	for _, query := range []string{"from=2026-10-07&to=2027-10-07&action=receptionBooking", "from=2026-02-29&to=2026-03-01&action=receptionBooking", "from=2026-10-08&to=2026-10-07&action=receptionBooking"} {
		if w = call("staff", query); w.Code != 400 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	w = call("staff", "from=2026-10-07&to=2026-10-07&action=receptionBooking")
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"actions"`) || !strings.Contains(w.Body.String(), "Clinic holiday") {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestHolidayPreviewCountsBookingsThatCrossIntoTheHoliday(t *testing.T) {
	h := setup(t)
	h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T23:50:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "before-holiday", 200)
	setMutationHoliday(t, h, "2026-10-07")
	code, out := h.call("staff", "GET", "holidays/availability?from=2026-10-07&to=2026-10-07&action=receptionBooking", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	day := out["data"].(map[string]any)["days"].([]any)[0].(map[string]any)
	if day["bookingCount"] != float64(1) {
		t.Fatalf("cross-boundary booking missing from holiday impact: %v", day)
	}
	code, out = h.call("staff", "GET", "holidays/availability?from=2026-10-06&to=2026-10-06&action=receptionBooking&startAt=2026-10-06T20:50:00Z&visitType=consult&priority=normal", "", "")
	if code != 200 || out["data"].(map[string]any)["interval"].(map[string]any)["allowed"] != false {
		t.Fatal("inferred appointment duration omitted holiday boundary", code, out)
	}
}

func TestHolidayAvailabilityRechecksCurrentStaffReadAuthority(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["payments.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "holidays/availability?from=2026-10-07&to=2026-10-07&action=receptionBooking", "", "")
	if code != 403 {
		t.Fatal("stale staff grants could still inspect availability", code, out)
	}
}

// Role-based accounts store no direct grants; their authority is the role's.
func TestHolidayAvailabilityAcceptsRoleBasedAdministrator(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'; INSERT INTO system_roles(id,version) VALUES('admin',1) ON CONFLICT(id) DO NOTHING; INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('s','admin') ON CONFLICT(user_id) DO UPDATE SET workspace_role='admin'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "holidays/availability?from=2026-10-07&to=2026-10-07&action=receptionBooking", "", "")
	if code != 200 {
		t.Fatal("role-based administrator could not read availability", code, out)
	}
	if _, ok := out["data"].(map[string]any)["days"].([]any)[0].(map[string]any)["bookingCount"]; !ok {
		t.Fatal("role-based administrator lost the booking preview", out)
	}
}

func TestHolidayAvailabilityBeforeScheduleConfiguration(t *testing.T) {
	for _, tc := range []struct{ portal, action string }{
		{"staff", "attendance"},
		{"staff", "receptionBooking"},
		{"guardian", "guardianRequest"},
	} {
		for _, mode := range []string{"day", "timed"} {
			t.Run(tc.portal+"/"+tc.action+"/"+mode, func(t *testing.T) {
				h := setup(t)
				if _, err := h.db.Exec(`DELETE FROM settings WHERE key='schedule'`); err != nil {
					t.Fatal(err)
				}
				code, out := h.call(tc.portal, "GET", "holidays/availability?from=2026-09-28&to=2026-11-08&action="+tc.action+"&mode="+mode, "", "")
				if code != 200 {
					t.Fatal("an unconfigured holiday calendar must remain readable", code, out)
				}
				data := out["data"].(map[string]any)
				if data["dayBasis"] != "calendar" || data["workdayConfigured"] != false || data["today"] != "2026-10-06" || data["operatingDay"] != "2026-10-06" {
					t.Fatal("unconfigured calendar must use the server's Cairo date", data)
				}
				days := data["days"].([]any)
				if len(days) != 42 {
					t.Fatalf("expected 42 calendar days, got %d", len(days))
				}
				for _, raw := range days {
					day := raw.(map[string]any)
					if day["holiday"] != false || day["allowed"] != true {
						t.Fatal("no configured holidays should impose no holiday restriction", day)
					}
				}
				var saved int
				if err := h.db.QueryRow(`SELECT COUNT(*) FROM settings WHERE key='schedule'`).Scan(&saved); err != nil || saved != 0 {
					t.Fatal("availability must not invent schedule settings", saved, err)
				}
			})
		}
	}
}

func TestHolidayAvailabilityMissingScheduleDoesNotEnableBooking(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`DELETE FROM settings WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "POST", "appointments", `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","source":"phone"}`, "unconfigured-booking")
	if code != 409 || out["error"].(map[string]any)["code"] != "schedule_not_configured" {
		t.Fatal("booking must still require its configured schedule", code, out)
	}
	var count int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count); err != nil || count != 0 {
		t.Fatal("unconfigured booking created an appointment", count, err)
	}
}

func TestHolidayAvailabilityDoesNotHideInvalidConfiguration(t *testing.T) {
	for _, raw := range []string{
		`{"holidayCalendar":{"dayBasis":"invalid"}}`,
		`{"visitTypes":[{"id":"consult","priceMinor":-1}]}`,
	} {
		t.Run(raw, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE settings SET value=? WHERE key='schedule'`, raw); err != nil {
				t.Fatal(err)
			}
			code, out := h.call("staff", "GET", "holidays/availability?from=2026-10-07&to=2026-10-07&action=attendance", "", "")
			if code != 409 || out["error"].(map[string]any)["code"] != "invalid_schedule" {
				t.Fatal("invalid settings must not be treated as an empty calendar", code, out)
			}
		})
	}
}

func TestHolidayTimedCalendarKeepsPartlyAvailableCivilDatesSelectable(t *testing.T) {
	h := setup(t)
	setMutationHoliday(t, h, "2026-10-07")
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.holidayCalendar.dayBasis','workday','$.workday',json('{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	query := "holidays/availability?from=2026-10-07&to=2026-10-07&action=receptionBooking&mode=timed"
	code, out := h.call("staff", "GET", query, "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	day := out["data"].(map[string]any)["days"].([]any)[0].(map[string]any)
	if day["allowed"] != true || day["holiday"] != true {
		t.Fatal("civil day contains permitted previous workday hours", day)
	}
	for _, tc := range []struct {
		at      string
		allowed bool
	}{{"2026-10-06T22:00:00Z", true}, {"2026-10-07T10:00:00Z", false}} {
		code, out = h.call("staff", "GET", query+"&startAt="+tc.at+"&visitType=consult&priority=normal", "", "")
		if code != 200 || out["data"].(map[string]any)["interval"].(map[string]any)["allowed"] != tc.allowed {
			t.Fatal(tc.at, code, out)
		}
	}
	if _, err := h.db.Exec(`UPDATE settings SET value=json_insert(value,'$.holidayCalendar.entries[#]',json('{"id":"previous","name":"Previous workday","kind":"date","startDate":"2026-10-06","enabled":true}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "GET", query, "", "")
	if code != 200 || out["data"].(map[string]any)["days"].([]any)[0].(map[string]any)["allowed"] != false {
		t.Fatal("fully unavailable civil day must be disabled", code, out)
	}
}
