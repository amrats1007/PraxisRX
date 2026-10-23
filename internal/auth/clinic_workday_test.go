package auth

import (
	"encoding/json"
	"reflect"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestClinicWorkdaySettingsHTTPPreservesBookingAndEnforcesVersion(t *testing.T) {
	f := fixture(t)
	now := time.Date(2026, 10, 23, 8, 0, 0, 0, time.UTC) // 11am in Cairo.
	f.svc.e.Now = func() time.Time { return now }
	admin := f.actor("workday-admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	reader := f.actor("workday-reader", "staff", []string{"settings.read"})
	var schedule map[string]any
	if err := json.Unmarshal([]byte(`{"weeklyHours":[{"day":0,"opens":"09:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}],"dailyLimits":[{"day":0,"normal":10,"urgent":2}]}`), &schedule); err != nil {
		t.Fatal(err)
	}
	booking := core.JSON(schedule)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "booking", core.JSON(map[string]any{"version": 0, "value": schedule})), 200)
	schedule["workday"] = map[string]any{"startsAt": "12:00", "endsAt": "22:00", "endsNextDay": false}
	body := core.JSON(map[string]any{"version": 1, "value": schedule})
	wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/settings/schedule", "reader-workday", body), 403)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "activate-workday", body), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "stale-workday", body), 409)
	response := f.request(reader, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, response, 200)
	settings := data(t, response)
	saved := settings["schedule"].(map[string]any)
	if !reflect.DeepEqual(saved["workday"], schedule["workday"]) {
		t.Fatal("workday definition did not round-trip", saved)
	}
	delete(saved, "workday")
	if core.JSON(saved) != booking {
		t.Fatal("workday save changed booking settings", saved)
	}
	current := settings["_workday"].(map[string]any)
	if current["day"] != "2026-10-22" || current["nextDayAt"] != "2026-10-23T09:00:00Z" {
		t.Fatal("settings lost authoritative operating-day snapshot", current)
	}
	// A booking form that predates workday support cannot silently disable it.
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "remove-workday", core.JSON(map[string]any{"version": 2, "value": saved})), 400)
	var version int
	if err := f.db.QueryRow("SELECT version FROM settings WHERE key='schedule'").Scan(&version); err != nil || version != 2 {
		t.Fatal("rejected writes changed settings version", version, err)
	}
}
