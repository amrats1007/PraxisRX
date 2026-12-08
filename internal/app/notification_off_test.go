package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

// A turned-off notification leaves nothing behind: no bell entry, no popup and
// no row in the notification log. Turning it back on never backfills.
func TestTurnedOffNotificationsAreNeverRecorded(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "off-admin", "staff", []string{"*"})
	reader := fileActor(t, a, "off-reader", "staff", []string{"clinical.read"})
	version := int64(1)
	save := func(change func(*notifications.Policy)) {
		t.Helper()
		p := notifications.DefaultPolicy()
		change(&p)
		w := fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", core.ID(), core.JSON(map[string]any{"version": version, "policy": p}))
		fileStatus(t, w, 200)
		version = int64(fileData(t, w)["version"].(float64))
	}
	decisions := func() int {
		t.Helper()
		var n int
		if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM notification_decisions`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for name, change := range map[string]func(*notifications.Policy){
		"master": func(p *notifications.Policy) { p.Enabled = false },
		"portal": func(p *notifications.Policy) { p.Portals.Staff = false },
		"kind":   func(p *notifications.Policy) { p.Kinds["staff.guardian_results"] = false },
	} {
		save(change)
		outboxEvent(t, a, "off-"+name, "guardian", "test.guardian_submit", "order", core.Now())
		if items := bellItems(t, a, reader); len(items) != 0 {
			t.Fatalf("%s off delivered %v", name, items)
		}
		history := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/history", "", "")
		if items := notificationFeedItems(t, history); len(items) != 0 || decisions() != 0 {
			t.Fatalf("%s off was recorded: %s", name, history.Body.String())
		}
	}
	var cursor, high int64
	if err := a.Engine.DB.QueryRow(`SELECT (SELECT seq FROM notification_cursors WHERE user_id='off-reader'),(SELECT MAX(seq) FROM outbox)`).Scan(&cursor, &high); err != nil || cursor != high {
		t.Fatalf("the cursor must still move past turned-off events: %d of %d %v", cursor, high, err)
	}
	save(func(*notifications.Policy) {})
	if items := bellItems(t, a, reader); len(items) != 0 {
		t.Fatal("turning notifications on again backfilled", items)
	}
	outboxEvent(t, a, "on-again", "guardian", "test.guardian_submit", "order", core.Now())
	if got := bellIDs(bellItems(t, a, reader)); got != "on-again" {
		t.Fatalf("new events after turning on: %s", got)
	}
	history := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/history", "", "")
	items := notificationFeedItems(t, history)
	recipients := map[string]bool{}
	for _, raw := range items {
		item := raw.(map[string]any)
		recipients[item["recipientName"].(string)] = true
		if item["eventId"] != "on-again" || item["kind"] != "staff.guardian_results" || item["titleAr"] != "نتيجة فحص من ولي الأمر" || item["read"] != false {
			t.Fatal(item)
		}
	}
	if len(items) != 2 || !recipients["off-reader"] || !recipients["off-admin"] {
		t.Fatal(history.Body.String())
	}
}
