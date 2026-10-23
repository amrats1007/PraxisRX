package auth

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

const holidaySettingsCalendar = `{"dayBasis":"workday","defaults":{"directVisit":false,"receptionBooking":false,"attendance":true,"guardianRequest":false,"followupBooking":true,"bookingApproval":false,"reschedule":false},"entries":[{"id":"eid-internal","name":"Internal Eid holiday","enabled":true,"kind":"date","startDate":"2027-03-10","annual":true,"customized":true,"overrides":{"attendance":"inherit","followupBooking":"allow","guardianRequest":"deny"}},{"id":"break","name":"Inclusive break","enabled":false,"kind":"range","startDate":"2027-04-01","endDate":"2027-04-03"},{"id":"weekly","name":"Weekly closure","enabled":true,"kind":"weekly","weekdays":[5,6]}]}`
const holidaySettingsSchedule = `{"days":[0,1],"opens":"09:00","closes":"16:00","weeklyHours":[{"day":0,"opens":"09:00","closes":"16:00"},{"day":1,"opens":"10:00","closes":"17:00"}],"workday":{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false},"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Hidden consultation","durationMinutes":20,"priceMinor":25000,"urgentPriceMinor":30000,"enabled":true,"doctorFollowup":true}],"dailyLimits":[{"day":0,"normal":12,"urgent":2,"visitTypes":[{"visitType":"consult","normal":8,"urgent":1}]}],"portalLimits":{"daily":5,"total":20,"visitTypes":[{"visitType":"consult","daily":3}]},"holidayCalendar":` + holidaySettingsCalendar + `}`

func seedHolidaySettings(t *testing.T, f *authFixture) {
	t.Helper()
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('schedule',?,11,'now')`, holidaySettingsSchedule); err != nil {
		t.Fatal(err)
	}
}

func readHolidaySettings(t *testing.T, f *authFixture) (string, int) {
	t.Helper()
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='schedule'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	return raw, version
}

func holidaySettingsValue(t *testing.T, raw string) map[string]any {
	t.Helper()
	var value map[string]any
	if err := json.Unmarshal([]byte(raw), &value); err != nil {
		t.Fatal(err)
	}
	return value
}

func TestHolidaySettingsStrictNestedContract(t *testing.T) {
	if !validateSetting("schedule", json.RawMessage(holidaySettingsSchedule)) {
		t.Fatal("valid typed holiday calendar rejected")
	}
	for _, tc := range []struct{ name, calendar string }{
		{"calendar string", `"closed"`},
		{"calendar array", `[]`},
		{"unknown calendar field", `{"dayBasis":"calendar","notes":"private"}`},
		{"unknown day basis", `{"dayBasis":"device"}`},
		{"defaults array", `{"defaults":[]}`},
		{"unknown default action", `{"defaults":{"walkIn":true}}`},
		{"string default", `{"defaults":{"attendance":"true"}}`},
		{"number default", `{"defaults":{"attendance":1}}`},
		{"null default", `{"defaults":{"attendance":null}}`},
		{"entries object", `{"entries":{}}`},
		{"enabled string", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","enabled":"true"}]}`},
		{"enabled null", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","enabled":null}]}`},
		{"annual null", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","annual":null}]}`},
		{"customized null", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","customized":null}]}`},
		{"invalid date", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-02-29"}]}`},
		{"malformed date", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"10/03/2027"}]}`},
		{"reversed range", `{"entries":[{"id":"h","name":"Holiday","kind":"range","startDate":"2027-03-12","endDate":"2027-03-10"}]}`},
		{"invalid weekday", `{"entries":[{"id":"h","name":"Holiday","kind":"weekly","weekdays":[7]}]}`},
		{"weekday string", `{"entries":[{"id":"h","name":"Holiday","kind":"weekly","weekdays":["5"]}]}`},
		{"duplicate weekday", `{"entries":[{"id":"h","name":"Holiday","kind":"weekly","weekdays":[5,5]}]}`},
		{"unknown override action", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","overrides":{"staff": "allow"}}]}`},
		{"invalid override", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","overrides":{"attendance":"yes"}}]}`},
		{"boolean override", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","overrides":{"attendance":true}}]}`},
		{"unknown entry field", `{"entries":[{"id":"h","name":"Holiday","kind":"date","startDate":"2027-03-10","staffNotes":"private"}]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			value := strings.Replace(holidaySettingsSchedule, holidaySettingsCalendar, tc.calendar, 1)
			if validateSetting("schedule", json.RawMessage(value)) {
				t.Fatalf("malformed holiday calendar accepted: %s", tc.calendar)
			}
		})
	}
	for _, calendar := range []string{`null`, `{"dayBasis":"calendar","defaults":{},"entries":[]}`, `{"entries":[{"id":"leap","name":"Leap day","kind":"date","startDate":"2028-02-29"}]}`} {
		if !validateSetting("schedule", json.RawMessage(strings.Replace(holidaySettingsSchedule, holidaySettingsCalendar, calendar, 1))) {
			t.Fatalf("optional or valid calendar rejected: %s", calendar)
		}
	}
}

func TestHolidaySettingsInvalidWritesAndVersionConflictsKeepSavedCalendar(t *testing.T) {
	f := fixture(t)
	admin := f.actor("holiday-owner", "staff", []string{"*"})
	seedHolidaySettings(t, f)
	for i, calendar := range []string{
		`{"dayBasis":"device"}`,
		`{"defaults":{"attendance":"false"}}`,
		`{"entries":[{"id":"bad","name":"Invalid date","kind":"date","startDate":"2027-02-30"}]}`,
		`{"entries":[{"id":"bad","name":"Unknown action","kind":"date","startDate":"2027-03-10","overrides":{"book":"allow"}}]}`,
	} {
		value := strings.Replace(holidaySettingsSchedule, holidaySettingsCalendar, calendar, 1)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", fmt.Sprintf("invalid-holiday-%d", i), `{"version":11,"value":`+value+`}`), 400)
		raw, version := readHolidaySettings(t, f)
		if version != 11 || raw != holidaySettingsSchedule {
			t.Fatalf("invalid save changed schedule: version=%d value=%s", version, raw)
		}
	}
	changed := strings.Replace(holidaySettingsSchedule, "Internal Eid holiday", "Uncommitted local holiday", 1)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "stale-holiday", `{"version":10,"value":`+changed+`}`), 409)
	raw, version := readHolidaySettings(t, f)
	if version != 11 || raw != holidaySettingsSchedule {
		t.Fatalf("version conflict changed schedule: version=%d value=%s", version, raw)
	}
}

func TestHolidaySettingsRoundTripPreservesEveryScheduleSiblingAndPublicPrivacy(t *testing.T) {
	f := fixture(t)
	admin := f.actor("holiday-owner", "staff", []string{"*"})
	seedHolidaySettings(t, f)
	value := holidaySettingsValue(t, holidaySettingsSchedule)
	calendar := value["holidayCalendar"].(map[string]any)
	calendar["entries"].([]any)[0].(map[string]any)["name"] = "Renamed internal holiday"
	saved := f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "holiday-roundtrip", core.JSON(map[string]any{"version": 11, "value": value}))
	wantStatus(t, saved, 200)
	if !reflect.DeepEqual(data(t, saved)["value"], value) {
		t.Fatalf("saved response dropped schedule values: %s", saved.Body.String())
	}
	value["weeklyHours"].([]any)[0].(map[string]any)["opens"] = "08:00"
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "hours-preserve-holiday", core.JSON(map[string]any{"version": 12, "value": value})), 200)
	raw, version := readHolidaySettings(t, f)
	if version != 13 || !reflect.DeepEqual(holidaySettingsValue(t, raw), value) {
		t.Fatalf("roundtrip dropped sibling settings: version=%d value=%s", version, raw)
	}
	read := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	if !reflect.DeepEqual(data(t, read)["schedule"], value) {
		t.Fatalf("settings read differs from saved schedule: %s", read.Body.String())
	}
	public := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, public, 200)
	for _, secret := range []string{"holidayCalendar", "Renamed internal holiday", "eid-internal", "overrides", "bookingApproval"} {
		if strings.Contains(public.Body.String(), secret) {
			t.Fatalf("public clinic leaked holiday administration %q: %s", secret, public.Body.String())
		}
	}
}

func TestHolidaySettingsManagedHoursOnlyAndIndependentDataLocks(t *testing.T) {
	f := fixture(t)
	owner := f.actor("holiday-owner", "staff", []string{"*"})
	seedHolidaySettings(t, f)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "holiday-hours-editor", `{"portal":"staff","username":"holidayhours","name":"Hours editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"hours":3}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"holidayhours","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	read := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	hours := data(t, read)["schedule"].(map[string]any)
	if _, present := hours["holidayCalendar"]; !present {
		t.Fatalf("hours-only reader cannot see its holiday calendar: %s", read.Body.String())
	}
	for _, sibling := range []string{"visitTypes", "dailyLimits", "portalLimits"} {
		if _, present := hours[sibling]; present {
			t.Fatalf("hours-only read leaked %s", sibling)
		}
	}
	ownerActor := core.Actor{ID: "holiday-owner", Portal: "staff", Permissions: []string{"*"}}
	for _, sibling := range []string{"visit-types", "daily-capacity", "portal-capacity"} {
		if _, err := f.svc.e.SetDataLock(t.Context(), ownerActor, "close-holiday-sibling-"+sibling, core.DataResource{ApplicationID: sibling, Type: "setting", ID: "schedule"}, 0, true); err != nil {
			t.Fatal(err)
		}
	}
	hours["holidayCalendar"].(map[string]any)["entries"].([]any)[0].(map[string]any)["name"] = "Hours-only calendar update"
	saved := f.request(client, "PUT", "/api/v1/staff/settings/schedule", "hours-only-holiday-save", core.JSON(map[string]any{"version": 11, "value": hours}))
	wantStatus(t, saved, 200)
	if strings.Contains(saved.Body.String(), "Hidden consultation") || strings.Contains(saved.Body.String(), "dailyLimits") || strings.Contains(saved.Body.String(), "portalLimits") {
		t.Fatalf("scoped receipt leaked a denied sibling: %s", saved.Body.String())
	}
	raw, version := readHolidaySettings(t, f)
	stored, original := holidaySettingsValue(t, raw), holidaySettingsValue(t, holidaySettingsSchedule)
	for _, field := range []string{"days", "opens", "closes", "weeklyHours", "workday", "visitTypes", "dailyLimits", "portalLimits"} {
		if !reflect.DeepEqual(stored[field], original[field]) {
			t.Fatalf("hours-only holiday save changed sibling %s: %s", field, raw)
		}
	}
	if version != 12 || stored["holidayCalendar"].(map[string]any)["entries"].([]any)[0].(map[string]any)["name"] != "Hours-only calendar update" {
		t.Fatalf("holiday update did not persist: version=%d value=%s", version, raw)
	}
	hours["visitTypes"] = []any{}
	wantStatus(t, f.request(client, "PUT", "/api/v1/staff/settings/schedule", "holiday-forbidden-sibling", core.JSON(map[string]any{"version": 12, "value": hours})), 403)
	delete(hours, "visitTypes")
	if _, err := f.svc.e.SetDataLock(t.Context(), ownerActor, "close-holiday-hours", core.DataResource{ApplicationID: "hours", Type: "setting", ID: "schedule"}, 0, true); err != nil {
		t.Fatal(err)
	}
	hours["holidayCalendar"].(map[string]any)["entries"].([]any)[0].(map[string]any)["name"] = "Must stay unsaved"
	wantStatus(t, f.request(client, "PUT", "/api/v1/staff/settings/schedule", "holiday-hours-locked", core.JSON(map[string]any{"version": 12, "value": hours})), 423)
	lockedRaw, lockedVersion := readHolidaySettings(t, f)
	if lockedVersion != 12 || lockedRaw != raw {
		t.Fatalf("hours lock allowed holiday mutation: version=%d value=%s", lockedVersion, lockedRaw)
	}
}
