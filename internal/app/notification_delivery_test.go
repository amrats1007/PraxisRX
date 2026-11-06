package app

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
	"testing"
)

func TestNotificationProspectiveDeliveryAndClaims(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "notice-admin", "staff", []string{"*"})
	user := fileActor(t, a, "notice-user", "staff", []string{"patients.read"})
	first := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings", "", "")
	fileStatus(t, first, 200)
	p := notifications.DefaultPolicy()
	p.Defaults.Popup = true
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "policy-v2", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('old-visible','other','visit.room_entry','visit',?)`, core.Now())
	p.Enabled = false
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "policy-v3", core.JSON(map[string]any{"version": 2, "policy": p})), 200)
	for i := 0; i < 240; i++ {
		execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'other','account.update','private',?)`, fmt.Sprint(i), core.Now())
	}
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('new-hidden','other','visit.room_entry','visit',?)`, core.Now())
	feed := fileJSON(t, a, user, "GET", "/api/v1/staff/notifications?limit=40", "", "")
	fileStatus(t, feed, 200)
	data := fileData(t, feed)
	items := data["items"].([]any)
	if len(items) != 2 || items[0].(map[string]any)["id"] != "old-visible" || items[0].(map[string]any)["policyVersion"] != float64(2) || items[1].(map[string]any)["action"] != "notification.policy.update" {
		t.Fatalf("delayed policy boundary or unrelated scan failed: %s", feed.Body.String())
	}
	for i, want := range []bool{true, false} {
		claim := fileJSON(t, a, user, "POST", "/api/v1/staff/notifications/old-visible/present", fmt.Sprint(i), `{}`)
		fileStatus(t, claim, 200)
		if fileData(t, claim)["claimed"] != want {
			t.Fatal(claim.Body.String())
		}
	}
	fileStatus(t, fileJSON(t, a, user, "POST", "/api/v1/staff/notifications/new-hidden/read", "read", `{}`), 404)
	fileStatus(t, fileJSON(t, a, user, "POST", "/api/v1/staff/notifications/read-all", "all", `{}`), 200)
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "stale", core.JSON(map[string]any{"version": 1, "policy": p})), 409)
	execFixture(t, a, `UPDATE users SET permissions='["settings.read"]' WHERE id='notice-user'`)
	feed = fileJSON(t, a, user, "GET", "/api/v1/staff/notifications?limit=40", "", "")
	fileStatus(t, feed, 200)
	remaining := fileData(t, feed)["items"].([]any)
	if len(remaining) != 1 || remaining[0].(map[string]any)["action"] != "notification.policy.update" {
		t.Fatal("lost authorization still exposes feed")
	}
	fileStatus(t, fileJSON(t, a, user, "POST", "/api/v1/staff/notifications/old-visible/read", "revoked", `{}`), 404)
}
