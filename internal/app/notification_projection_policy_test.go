package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
	"testing"
)

func TestHistoricalNotificationSourceRuleControlsSanitizedGuardianDelivery(t *testing.T) {
	a, admin, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,restricted,created_by,created_at) VALUES('private-record','child','note','{"text":"private"}','saved',1,'doctor',?)`, core.Now())
	p := notifications.DefaultPolicy()
	off := false
	p.Rules = []notifications.Rule{{ID: "restriction-rule", Scope: "event", Target: "record.restrict", Recipient: "workspaceRole", RecipientID: "guardian", Enabled: &off}}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "retired-source", core.JSON(map[string]any{"version": 1, "policy": p})), 400)
	// Existing policy decisions must still apply to retained source events.
	execFixture(t, a, `UPDATE notification_policy_versions SET policy=? WHERE version=1`, core.JSON(p))
	execFixture(t, a, `UPDATE settings SET value=? WHERE key='notifications'`, core.JSON(p))
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('suppressed-source','doctor','record.restrict','private-record',?)`, core.Now())
	feed := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/notifications?limit=40", "", "")
	for _, raw := range notificationFeedItems(t, feed) {
		if raw.(map[string]any)["id"] == "suppressed-source" {
			t.Fatal("source rule did not suppress projected delivery", feed.Body.String())
		}
	}
	var decision string
	if err := a.Engine.DB.QueryRow(`SELECT decision FROM notification_decisions WHERE user_id='guardian' AND event_id='suppressed-source'`).Scan(&decision); err != nil || decision != "suppressed" {
		t.Fatal(decision, err)
	}
	p.Rules = nil
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "deliver-source", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('delivered-source','doctor','record.restrict','private-record',?)`, core.Now())
	feed = fileJSON(t, a, guardian, "GET", "/api/v1/guardian/notifications?limit=40", "", "")
	found := false
	for _, raw := range notificationFeedItems(t, feed) {
		item := raw.(map[string]any)
		if item["id"] != "delivered-source" {
			continue
		}
		found = true
		if item["action"] != "record.visibility.changed" || item["resource"] != "child" || item["titleEn"] != "Record Availability Updated" {
			t.Fatal("safe projected label/source boundary was lost", feed.Body.String())
		}
	}
	if !found {
		t.Fatal("eligible projected source not delivered")
	}
	p.Rules = []notifications.Rule{{ID: "invalid-projection", Scope: "event", Target: "record.visibility.changed", Recipient: "everyone"}}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "invalid-projection", core.JSON(map[string]any{"version": 2, "policy": p})), 400)
}
