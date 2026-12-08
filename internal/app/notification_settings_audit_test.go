package app

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

// A deleted access role can no longer match any account, so its leftover
// exception must not block saving or previewing unrelated changes.
func TestNotificationSettingsIgnoreDeletedAccessRoleExceptions(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "audit-admin", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO access_roles(id,name_ar,name_en,version) VALUES('gone','دور محذوف','Removed',1)`)
	off := false
	p := notifications.DefaultPolicy()
	p.Rules = []notifications.Rule{{ID: "gone-rule", Scope: "all", Recipient: "accessRole", RecipientID: "gone", Sound: &off}}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "with-role", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `DELETE FROM access_roles WHERE id='gone'`)

	read := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings", "", "")
	fileStatus(t, read, 200)
	data := fileData(t, read)
	policy := data["policy"].(map[string]any)
	if rules := policy["rules"].([]any); len(rules) != 0 {
		t.Fatalf("deleted role exception is still offered for editing: %v", rules)
	}
	preview := core.JSON(map[string]any{"policy": policy, "action": "visit.room_entry", "recipientId": "audit-admin"})
	fileStatus(t, fileJSON(t, a, admin, "POST", "/api/v1/staff/notification-settings/preview", "", preview), 200)
	policy["enabled"] = false
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "after-delete", core.JSON(map[string]any{"version": data["version"], "policy": policy})), 200)

	// A draft that still names a missing recipient gets an actionable error.
	p.Rules[0].RecipientID = "missing"
	stale := fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "stale-draft", core.JSON(map[string]any{"version": 3, "policy": p}))
	fileStatus(t, stale, 400)
	if !strings.Contains(stale.Body.String(), "notification_recipient_unavailable") {
		t.Fatalf("missing recipient error is not specific: %s", stale.Body.String())
	}
}

func TestNotificationSettingsNameCorrectableMistakes(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "audit-admin", "staff", []string{"*"})
	quiet := notifications.DefaultPolicy()
	quiet.Quiet.Enabled = true
	quiet.Quiet.Start, quiet.Quiet.End = "22:00", "22:00"
	duration := notifications.DefaultPolicy()
	duration.Presentation.DurationSeconds = 45
	for code, p := range map[string]notifications.Policy{"notification_quiet_hours_invalid": quiet, "notification_duration_invalid": duration} {
		save := fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", code, core.JSON(map[string]any{"version": 1, "policy": p}))
		fileStatus(t, save, 400)
		preview := fileJSON(t, a, admin, "POST", "/api/v1/staff/notification-settings/preview", "", core.JSON(map[string]any{"policy": p, "action": "visit.room_entry", "recipientId": "audit-admin"}))
		fileStatus(t, preview, 400)
		for _, response := range []string{save.Body.String(), preview.Body.String()} {
			if !strings.Contains(response, code) {
				t.Fatalf("expected %s, got %s", code, response)
			}
		}
	}
}

// Suppressed decisions never reached the notification center, so they are
// reported as such rather than as unread.
func TestNotificationHistoryReportsBellDelivery(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "audit-admin", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('audit-event','someone','visit.room_entry','visit',?)`, core.Now())
	history := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/history?limit=100", "", "")
	fileStatus(t, history, 200)
	items := fileData(t, history)["items"].([]any)
	if len(items) == 0 {
		t.Fatal("history has no decisions")
	}
	for _, raw := range items {
		item := raw.(map[string]any)
		bell, ok := item["bell"].(bool)
		if !ok {
			t.Fatalf("history item has no bell flag: %v", item)
		}
		if item["decision"] == "suppressed" && (bell || item["read"] != false) {
			t.Fatalf("suppressed decision reported a bell entry: %v", item)
		}
	}
}
