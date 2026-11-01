package app

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

// Delivery fixtures opt in explicitly; production installations start off.
func enableFixtureNotifications(t *testing.T, a *App) {
	t.Helper()
	raw := core.JSON(notifications.DefaultPolicy())
	execFixture(t, a, `UPDATE notification_policy_versions SET policy=? WHERE version=1`, raw)
	execFixture(t, a, `UPDATE settings SET value=? WHERE key='notifications'`, raw)
}

func TestNotificationInstallationDefaultsDisableAllEventTypes(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "default-admin", "staff", []string{"*"})
	response := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings", "", "")
	fileStatus(t, response, 200)
	var settings struct {
		Data struct {
			Version int64                `json:"version"`
			Policy  notifications.Policy `json:"policy"`
		}
	}
	if err := json.Unmarshal(response.Body.Bytes(), &settings); err != nil {
		t.Fatal(err)
	}
	p := settings.Data.Policy
	if settings.Data.Version != 1 || len(p.Rules) != 1 {
		t.Fatalf("installation must seed one all-event rule: %s", response.Body.String())
	}
	rule := p.Rules[0]
	if rule.Scope != "all" || rule.Recipient != "everyone" || rule.Target != "" || rule.RecipientID != "" {
		t.Fatalf("installation rule must apply to all event types and recipients: %+v", rule)
	}
	for field, value := range map[string]*bool{"enabled": rule.Enabled, "bell": rule.Bell, "popup": rule.Popup, "sound": rule.Sound, "includeOwn": rule.IncludeOwn} {
		if value == nil || *value {
			t.Errorf("%s must be explicitly off, got %v", field, value)
		}
	}
	if !p.Enabled || !p.Portals.Staff || !p.Portals.Guardian || !p.Defaults.Bell || !p.Defaults.IncludeOwn {
		t.Fatal("installation rule must retain the general inherited settings shown in the reference")
	}
	if err := notifications.Validate(p); err != nil {
		t.Fatal(err)
	}
	for _, event := range notifications.Catalog() {
		for _, portal := range []string{"staff", "guardian"} {
			for _, own := range []bool{false, true} {
				if result := notifications.Evaluate(p, event.ID, notifications.Recipient{Portal: portal}, own, a.Engine.Now()); result.Delivery.Any() {
					t.Fatalf("installation delivered %s to %s (own=%v): %+v", event.ID, portal, own, result)
				}
			}
		}
	}
	reader := fileActor(t, a, "default-reader", "staff", []string{"patients.read"})
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('default-hidden','other','visit.room_entry','visit',?)`, core.Now())
	if items := notificationFeedItems(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40", "", "")); len(items) != 0 {
		t.Fatal("a new installation delivered notifications before opt-in", items)
	}
	var stored string
	if err := a.Engine.DB.QueryRow(`SELECT value FROM settings WHERE key='notifications'`).Scan(&stored); err != nil || stored != core.JSON(p) {
		t.Fatalf("settings snapshot differs from the installed policy: %v", err)
	}

	// A specific event can still be enabled without changing the master switch.
	on := true
	p.Rules = append(p.Rules, notifications.Rule{ID: "enabled-event", Scope: "event", Target: "visit.room_entry", Recipient: "everyone", Enabled: &on, Bell: &on})
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "enable-event", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('default-enabled','other','visit.room_entry','visit',?)`, core.Now())
	items := notificationFeedItems(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40", "", ""))
	if len(items) != 1 || items[0].(map[string]any)["id"] != "default-enabled" {
		t.Fatal("explicit event opt-in did not take effect prospectively", items)
	}
}

func TestNotificationInitializationPreservesSavedPolicy(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "existing-admin", "staff", []string{"*"})
	p := notifications.DefaultPolicy()
	p.Defaults.Popup = true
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
