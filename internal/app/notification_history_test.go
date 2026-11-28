package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
	"testing"
)

func TestNotificationHistoryReadAndPresentationFilters(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "admin", "staff", []string{"*"})
	reader := fileActor(t, a, "reader", "staff", []string{"patients.read"})
	// Fixture events are dated in the past; the account must predate them.
	execFixture(t, a, `UPDATE users SET created_at='2026-01-01T00:00:00Z' WHERE id='reader'`)
	p := notifications.DefaultPolicy()
	p.Defaults.Popup = true
	p.Defaults.Sound = true
	p.Quiet.Enabled = true
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "quiet", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('quiet-event','other','visit.room_entry','v','2026-10-23T20:00:00Z')`)
	p.Quiet.Enabled = false
	p.Mute.AllChannels = true
	p.Mute.Until = "2026-10-24T12:00:00Z"
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "muted", core.JSON(map[string]any{"version": 2, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('muted-event','other','visit.room_entry','v','2026-10-23T20:00:00Z')`)
	base := "/api/v1/staff/notification-settings/history?recipientId=reader&action=visit.room_entry"
	for _, filter := range []string{"&presentation=quiet&decision=delivered&read=unread", "&presentation=muted&decision=suppressed"} {
		w := fileJSON(t, a, admin, "GET", base+filter, "", "")
		items := notificationFeedItems(t, w)
		if len(items) != 1 {
			t.Fatal(w.Body.String())
		}
		status := items[0].(map[string]any)["presentationStatus"]
		if status != "quiet" && status != "muted" {
			t.Fatal(w.Body.String())
		}
	}
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/notifications/quiet-event/read", "", `{}`), 200)
	read := fileJSON(t, a, admin, "GET", base+"&read=read", "", "")
	if len(notificationFeedItems(t, read)) != 1 {
		t.Fatal(read.Body.String())
	}
	unread := fileJSON(t, a, admin, "GET", base+"&read=unread", "", "")
	if len(notificationFeedItems(t, unread)) != 0 {
		t.Fatal(unread.Body.String())
	}
	fileStatus(t, fileJSON(t, a, admin, "GET", base+"&presentation=invalid", "", ""), 400)
	page := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/history?limit=1", "", "")
	first := notificationFeedItems(t, page)
	next := fileData(t, page)["nextBefore"].(string)
	if next == "" {
		t.Fatal("history pagination missing cursor")
	}
	second := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/history?limit=1&before="+next, "", "")
	secondItems := notificationFeedItems(t, second)
	if len(secondItems) != 1 || first[0].(map[string]any)["id"] == secondItems[0].(map[string]any)["id"] {
		t.Fatal("history pagination duplicated row", second.Body.String())
	}
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('start-fraction','other','visit.room_entry','v','2026-10-22T21:00:00.123Z'),('next-day','other','visit.room_entry','v','2026-10-23T21:00:00Z')`)
	day := fileJSON(t, a, admin, "GET", base+"&from=2026-10-23&to=2026-10-23", "", "")
	dayItems := notificationFeedItems(t, day)
	if len(dayItems) != 3 {
		t.Fatal("Cairo date bounds lost fractional first second or included following midnight", day.Body.String())
	}
}
