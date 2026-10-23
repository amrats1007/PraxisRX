package app

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
	"testing"
)

func TestNotificationBellChannelBeforePagination(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "admin", "staff", []string{"*"})
	reader := fileActor(t, a, "reader", "staff", []string{"patients.read"})
	p := notifications.DefaultPolicy()
	p.Defaults.Bell = false
	p.Defaults.Popup = true
	yes := true
	p.Rules = []notifications.Rule{{ID: "room-bell", Scope: "event", Target: "visit.room_entry", Recipient: "everyone", Bell: &yes}}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "channels", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('bell','other','visit.room_entry','v',?)`, core.Now())
	for i := 0; i < 45; i++ {
		execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'other','visit.room_exit','v',?)`, fmt.Sprint(i), core.Now())
	}
	general := fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40", "", "")
	if len(notificationFeedItems(t, general)) != 40 {
		t.Fatal(general.Body.String())
	}
	bell := fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40&channel=bell", "", "")
	items := notificationFeedItems(t, bell)
	if len(items) != 1 || items[0].(map[string]any)["id"] != "bell" || fileData(t, bell)["unread"] != float64(1) {
		t.Fatal("channel filter must precede pagination", bell.Body.String())
	}
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?channel=secret", "", ""), 400)
	page := fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40&before="+fileData(t, general)["nextBefore"].(string), "", "")
	if len(notificationFeedItems(t, page)) != 7 {
		t.Fatal("pagination lost items", page.Body.String())
	}
}
func TestNotificationLegacyBaselineAndRetry(t *testing.T) {
	a := testApp(t)
	user := fileActor(t, a, "reader", "staff", []string{"patients.read"})
	execFixture(t, a, `DELETE FROM notification_policy_versions`)
	for i := 0; i < 205; i++ {
		execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'other','visit.room_entry','v',?)`, fmt.Sprint(i), core.Now())
	}
	if err := a.ensureNotificationPolicy(t.Context()); err != nil {
		t.Fatal(err)
	}
	a.Engine.DB.SetMaxOpenConns(1)
	execFixture(t, a, `CREATE TRIGGER fail_notification_cursor BEFORE UPDATE ON notification_cursors BEGIN SELECT RAISE(ABORT,'retry fixture'); END`)
	actor := core.Actor{ID: "reader", Portal: "staff", Permissions: []string{"patients.read"}}
	if _, err := a.processNotifications(t.Context(), actor); err == nil {
		t.Fatal("failed cursor update must be retried")
	}
	execFixture(t, a, `DROP TRIGGER fail_notification_cursor`)
	if _, err := a.processNotifications(t.Context(), actor); err != nil {
		t.Fatal(err)
	}
	var count, legacy, popups int
	if err := a.Engine.DB.QueryRow(`SELECT count(*),sum(legacy),sum(popup+sound) FROM notification_decisions WHERE user_id='reader'`).Scan(&count, &legacy, &popups); err != nil || count != 200 || legacy != 200 || popups != 0 {
		t.Fatal("legacy baseline or idempotence", count, legacy, popups, err)
	}
	first := fileJSON(t, a, user, "GET", "/api/v1/staff/notifications?limit=100", "", "")
	if len(notificationFeedItems(t, first)) != 100 {
		t.Fatal(first.Body.String())
	}
	claim := fileJSON(t, a, user, "POST", "/api/v1/staff/notifications/204/present", "", `{}`)
	fileStatus(t, claim, 200)
	if fileData(t, claim)["claimed"] != false {
		t.Fatal("legacy history presented")
	}
}

func TestNotificationMutedPolicyStillInvalidatesBothPortals(t *testing.T) {
	a, admin, guardian := fileFixture(t)
	p := notifications.DefaultPolicy()
	p.Enabled = false
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "disable", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	for _, actor := range []core.Actor{{ID: "staff", Portal: "staff"}, {ID: "guardian", Portal: "guardian"}} {
		events, _, err := a.eventList(t.Context(), actor, 0)
		if err != nil || len(events) != 1 || events[0].Action != "notification.policy.update" || events[0].Resource != "notifications" {
			t.Fatalf("policy stream invalidation missing or exposed policy: %+v %v", events, err)
		}
	}
	if items := notificationFeedItems(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/notifications?limit=40", "", "")); len(items) != 0 {
		t.Fatal("muted event entered bell", items)
	}
}
