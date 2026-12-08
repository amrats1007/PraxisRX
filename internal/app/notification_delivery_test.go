package app

import (
	"fmt"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func TestNotificationProspectiveDeliveryAndClaims(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "notice-admin", "staff", []string{"*"})
	user := fileActor(t, a, "notice-user", "staff", []string{"clinical.read"})
	fileStatus(t, fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings", "", ""), 200)
	p := notifications.DefaultPolicy()
	p.Sound = false
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "policy-v2", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	outboxEvent(t, a, "old-visible", "other", "test.guardian_submit", "order", core.Now())
	p.Enabled = false
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "policy-v3", core.JSON(map[string]any{"version": 2, "policy": p})), 200)
	for i := 0; i < 240; i++ {
		outboxEvent(t, a, fmt.Sprint(i), "other", "account.update", "private", core.Now())
	}
	outboxEvent(t, a, "new-hidden", "other", "test.guardian_submit", "order", core.Now())
	feed := fileJSON(t, a, user, "GET", "/api/v1/staff/notifications?limit=40", "", "")
	items := notificationFeedItems(t, feed)
	if len(items) != 1 || items[0].(map[string]any)["id"] != "old-visible" || items[0].(map[string]any)["policyVersion"] != float64(2) {
		t.Fatalf("delayed policy boundary or unrelated scan failed: %s", feed.Body.String())
	}
	if delivery := items[0].(map[string]any)["delivery"].(map[string]any); delivery["sound"] != false || delivery["popup"] != true {
		t.Fatalf("delivery follows the policy in force: %v", delivery)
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
	if remaining := notificationFeedItems(t, fileJSON(t, a, user, "GET", "/api/v1/staff/notifications?limit=40", "", "")); len(remaining) != 0 {
		t.Fatal("lost authorization still exposes feed")
	}
	fileStatus(t, fileJSON(t, a, user, "POST", "/api/v1/staff/notifications/old-visible/read", "revoked", `{}`), 404)
}
