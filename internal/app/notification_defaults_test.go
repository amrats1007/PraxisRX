package app

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

// enableFixtureNotifications restores the installation policy for fixtures that
// changed it directly; new installations already start with it.
func enableFixtureNotifications(t *testing.T, a *App) {
	t.Helper()
	raw := core.JSON(notifications.DefaultPolicy())
	execFixture(t, a, `UPDATE notification_policy_versions SET policy=? WHERE version=1`, raw)
	execFixture(t, a, `UPDATE settings SET value=? WHERE key='notifications'`, raw)
}

func TestNotificationInstallationDefaultsTurnCuratedKindsOn(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "default-admin", "staff", []string{"*"})
	response := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings", "", "")
	fileStatus(t, response, 200)
	var settings struct {
		Data struct {
			Version int64                `json:"version"`
			Policy  notifications.Policy `json:"policy"`
			Kinds   []notifications.Kind `json:"kinds"`
		}
	}
	if err := json.Unmarshal(response.Body.Bytes(), &settings); err != nil {
		t.Fatal(err)
	}
	p := settings.Data.Policy
	if settings.Data.Version != 1 || p.Schema != notifications.PolicySchema || !p.Enabled || !p.Portals.Staff || !p.Portals.Guardian || !p.Popup || !p.Sound || p.Quiet.Enabled {
		t.Fatalf("installation policy: %s", response.Body.String())
	}
	if len(settings.Data.Kinds) != len(notifications.Kinds()) || len(p.Kinds) != len(notifications.Kinds()) {
		t.Fatalf("every curated kind is listed with its switch: %s", response.Body.String())
	}
	for _, k := range settings.Data.Kinds {
		if !p.Kinds[k.ID] || k.TitleAr == "" || k.DescriptionAr == "" {
			t.Fatalf("kind %+v must start on with an Arabic title and description", k)
		}
	}
	var stored string
	if err := a.Engine.DB.QueryRow(`SELECT value FROM settings WHERE key='notifications'`).Scan(&stored); err != nil || stored != core.JSON(notifications.DefaultPolicy()) {
		t.Fatalf("settings snapshot differs from the installed policy: %s %v", stored, err)
	}
	reader := fileActor(t, a, "default-reader", "staff", []string{"clinical.read", "patients.read"})
	outboxEvent(t, a, "routine", "other", "visit.room_entry", "visit", core.Now())
	outboxEvent(t, a, "curated", "guardian", "test.guardian_submit", "order", core.Now())
	if got := bellIDs(bellItems(t, a, reader)); got != "curated" {
		t.Fatalf("a new installation must deliver curated kinds only: %s", got)
	}
}

func TestNotificationInitializationPreservesSavedPolicy(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "existing-admin", "staff", []string{"*"})
	p := notifications.DefaultPolicy()
	p.Sound = false
	p.Kinds["guardian.records"] = false
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "existing-policy", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	for range 2 {
		if err := a.ensureNotificationPolicy(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	version, current, err := a.currentNotificationPolicy(t.Context())
	if err != nil || version != 2 || core.JSON(current) != core.JSON(p) {
		t.Fatalf("initialization overwrote the clinic's saved policy: version=%d err=%v", version, err)
	}
	var stored string
	var storedVersion, count int
	if err := a.Engine.DB.QueryRow(`SELECT value,version FROM settings WHERE key='notifications'`).Scan(&stored, &storedVersion); err != nil || storedVersion != 2 || stored != core.JSON(p) {
		t.Fatalf("initialization overwrote the settings snapshot: version=%d err=%v", storedVersion, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_policy_versions`).Scan(&count); err != nil || count != 2 {
		t.Fatalf("initialization added policy revisions: count=%d err=%v", count, err)
	}
}
