package auth

import (
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestHolidaySettingsSavePublishesCoarseAvailabilityEventOnlyOnSuccess(t *testing.T) {
	f := fixture(t)
	admin := f.actor("holiday-event-admin", "staff", []string{"*"})
	seedHolidaySettings(t, f)
	changed := strings.Replace(holidaySettingsSchedule, "Internal Eid holiday", "Changed Eid holiday", 1)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "stale-calendar-event", core.JSON(map[string]any{"version": 10, "value": holidaySettingsValue(t, changed)})), 409)
	var n int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='holiday.calendar.changed'`).Scan(&n); err != nil || n != 0 {
		t.Fatal("failed save emitted holiday event", n, err)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "saved-calendar-event", core.JSON(map[string]any{"version": 11, "value": holidaySettingsValue(t, changed)})), 200)
	var action, resource string
	if err := f.db.QueryRow(`SELECT action,resource FROM outbox WHERE action='holiday.calendar.changed'`).Scan(&action, &resource); err != nil || resource != "availability" {
		t.Fatal("missing sanitized event", action, resource, err)
	}
}
