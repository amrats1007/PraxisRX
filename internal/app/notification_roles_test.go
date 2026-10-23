package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
	"testing"
)

func TestNotificationAccessRoleChangesAreResolvedPerRecipient(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "admin", "staff", []string{"*"})
	reader := fileActor(t, a, "reader", "staff", []string{"patients.read"})
	execFixture(t, a, `INSERT INTO access_roles(id,name_ar,name_en,version) VALUES('notify','دور بإشعارات','Notify',1),('silent','دور بلا إشعارات','Silent',1)`)
	execFixture(t, a, `INSERT INTO access_role_grants(role_id,application_id,level) VALUES('notify','visits',1),('silent','visits',1)`)
	p := notifications.DefaultPolicy()
	p.Defaults.Bell = false
	yes := true
	p.Rules = []notifications.Rule{{ID: "notify-role", Scope: "all", Recipient: "accessRole", RecipientID: "notify", Bell: &yes}}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "role-policy", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('without-role','other','visit.room_entry','v',?)`, core.Now())
	if len(notificationFeedItems(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40", "", ""))) != 0 {
		t.Fatal("role exception applied to unassigned account")
	}
	execFixture(t, a, `INSERT INTO account_application_access(user_id,role_id,version) VALUES('reader','notify',1)`)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('with-role','other','visit.room_entry','v',?)`, core.Now())
	feed := fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40", "", "")
	items := notificationFeedItems(t, feed)
	if len(items) != 1 || items[0].(map[string]any)["id"] != "with-role" || items[0].(map[string]any)["resource"] != "application:visits" {
		t.Fatal("assigned role or projection missing", feed.Body.String())
	}
	execFixture(t, a, `UPDATE account_application_access SET role_id='silent',version=2 WHERE user_id='reader'`)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('role-changed','other','visit.room_entry','v',?)`, core.Now())
	feed = fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=40", "", "")
	items = notificationFeedItems(t, feed)
	if len(items) != 1 || items[0].(map[string]any)["id"] != "with-role" {
		t.Fatal("new event ignored role change or history was retroactively rewritten", feed.Body.String())
	}
	execFixture(t, a, `UPDATE access_role_grants SET level=0 WHERE role_id='silent'`)
	actor := core.Actor{ID: "reader", Portal: "staff"}
	if err := core.ApplyApplicationAccess(t.Context(), a.Engine.DB, &actor); err != nil {
		t.Fatal(err)
	}
	if _, err := a.authorizedNotification(t.Context(), actor, "with-role"); err == nil {
		t.Fatal("lost underlying application access still authorizes notification")
	}
}
