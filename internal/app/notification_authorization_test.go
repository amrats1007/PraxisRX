package app

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func notificationFeedItems(t *testing.T, w *httptest.ResponseRecorder) []any {
	t.Helper()
	fileStatus(t, w, 200)
	return fileData(t, w)["items"].([]any)
}

func TestNotificationAdministrationAccessAndValidation(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "notice-admin", "staff", []string{"*"})
	reader := fileActor(t, a, "notice-reader", "staff", []string{})
	execFixture(t, a, `INSERT INTO account_application_access(user_id,version) VALUES('notice-reader',1)`)
	execFixture(t, a, `INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('notice-reader','notifications',1)`)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings", "", ""), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings/history?limit=1", "", ""), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=1000&before=1", "", ""), 400)
	// The rule editor, recipient lookup and preview no longer exist.
	fileStatus(t, fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/recipients", "", ""), 404)
	fileStatus(t, fileJSON(t, a, admin, "POST", "/api/v1/staff/notification-settings/preview", "", `{}`), 404)
	p := notifications.DefaultPolicy()
	body := core.JSON(map[string]any{"version": 1, "policy": p})
	fileStatus(t, fileJSON(t, a, reader, "PUT", "/api/v1/staff/notification-settings", "cannot-edit", body), 403)

	quiet := notifications.DefaultPolicy()
	quiet.Quiet = notifications.Quiet{Enabled: true, Start: "09:00", End: "09:00"}
	rejected := fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "quiet", core.JSON(map[string]any{"version": 1, "policy": quiet}))
	fileStatus(t, rejected, 400)
	if !strings.Contains(rejected.Body.String(), "notification_quiet_hours_invalid") {
		t.Fatal(rejected.Body.String())
	}
	unknown := notifications.DefaultPolicy()
	unknown.Kinds["backup.snapshot"] = true
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "unknown", core.JSON(map[string]any{"version": 1, "policy": unknown})), 400)
	// A stale client still sending the old rule-based shape is refused, not misread.
	old := `{"version":1,"policy":{"enabled":true,"portals":{"staff":true,"guardian":true},"defaults":{"bell":true},"quiet":{"enabled":false,"start":"22:00","end":"08:00"},"rules":[]}}`
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "old-shape", old), 400)

	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "save", body), 200)
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "save", body), 200)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM audit WHERE action='notification.policy.update'`).Scan(&count); err != nil || count != 1 {
		t.Fatal("policy save audit or replay", count, err)
	}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "stale", body), 409)
	partial := notifications.DefaultPolicy()
	delete(partial.Kinds, "guardian.messages")
	saved := fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "partial", core.JSON(map[string]any{"version": 2, "policy": partial}))
	fileStatus(t, saved, 200)
	kinds := fileData(t, saved)["policy"].(map[string]any)["kinds"].(map[string]any)
	if kinds["guardian.messages"] != true || len(kinds) != len(notifications.Kinds()) {
		t.Fatal("a saved policy lists every kind, missing ones at their default", saved.Body.String())
	}
	execFixture(t, a, `UPDATE account_application_overrides SET application_id='clinic' WHERE user_id='notice-reader'`)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings", "", ""), 403)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings/history", "", ""), 403)
}

func TestNotificationClaimsReadsAndRevocation(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	other := fileActor(t, a, "other-doctor", "staff", []string{"appointments.read"})
	stamp := core.Now()
	commandReceipt(t, a, "message", "doctor", "conversation.message", "guardian", "{}", stamp)
	outboxEvent(t, a, "message", "doctor", "conversation.message", "guardian", stamp)
	reply := core.Now()
	commandReceipt(t, a, "reply", "guardian", "conversation.message", "guardian", "{}", reply)
	outboxEvent(t, a, "reply", "guardian", "conversation.message", "guardian", reply)
	if got := bellIDs(bellItems(t, a, guardian)); got != "message" {
		t.Fatal(got)
	}
	// Each account claims its own popup once, independent of the others.
	for _, c := range []fileClient{guardian, other} {
		id := map[string]string{"guardian": "message", "staff": "reply"}[c.portal]
		for i, want := range []bool{true, false} {
			claim := fileJSON(t, a, c, "POST", "/api/v1/"+c.portal+"/notifications/"+id+"/present", core.ID(), `{}`)
			if claim.Code != 200 {
				t.Fatal(c.portal, claim.Body.String())
			}
			if fileData(t, claim)["claimed"] != want {
				t.Fatal(c.portal, i, claim.Body.String())
			}
		}
	}
	// The author is never notified of their own message.
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/notifications/message/present", "", `{}`), 404)
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/notifications/read-all", "", `{}`), 200)
	var read int
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_reads WHERE user_id='guardian' AND event_id='message'`).Scan(&read); err != nil || read != 1 {
		t.Fatal("read-all", read, err)
	}
	execFixture(t, a, `UPDATE bindings SET revoked_at=? WHERE guardian_id='guardian'`, core.Now())
	execFixture(t, a, `UPDATE users SET active=0 WHERE id='guardian'`)
	history := fileJSON(t, a, doctor, "GET", "/api/v1/staff/notification-settings/history", "", "")
	if strings.Contains(history.Body.String(), "conversation.message") || strings.Contains(history.Body.String(), `"resource"`) {
		t.Fatal("history must name the notification, not its source", history.Body.String())
	}
}
