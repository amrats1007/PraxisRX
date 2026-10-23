package app

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
	"net/http/httptest"
	"strings"
	"testing"
)

func notificationFeedItems(t *testing.T, w *httptest.ResponseRecorder) []any {
	t.Helper()
	fileStatus(t, w, 200)
	return fileData(t, w)["items"].([]any)
}
func TestNotificationAdministrationAccessLocksAndValidation(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "notice-admin", "staff", []string{"*"})
	reader := fileActor(t, a, "notice-reader", "staff", []string{})
	execFixture(t, a, `INSERT INTO account_application_access(user_id,version) VALUES('notice-reader',1)`)
	execFixture(t, a, `INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('notice-reader','notifications',1)`)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings", "", ""), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings/recipients?search=notice&limit=1", "", ""), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings/recipients?limit=1000&offset=0", "", ""), 400)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=1000&before=1", "", ""), 400)
	p := notifications.DefaultPolicy()
	body := core.JSON(map[string]any{"version": 1, "policy": p})
	fileStatus(t, fileJSON(t, a, reader, "PUT", "/api/v1/staff/notification-settings", "cannot-edit", body), 403)
	preview := core.JSON(map[string]any{"policy": p, "action": "record.update", "recipientId": "notice-reader"})
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/notification-settings/preview", "", preview), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings/history?limit=1", "", ""), 200)
	fileStatus(t, fileJSON(t, a, admin, "POST", "/api/v1/staff/data-access", "close-notices", `{"applicationId":"notifications","resourceType":"setting","resourceId":"notifications","version":0,"closed":true}`), 200)
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "locked", body), 423)
	execFixture(t, a, `UPDATE data_locks SET closed=0 WHERE application_id='notifications'`)
	execFixture(t, a, `INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('notifications',1,1,'notice-admin','now')`)
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "app-closed", body), 423)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings", "", ""), 200)
	execFixture(t, a, `UPDATE application_access SET closed=0 WHERE application_id='notifications'`)
	for _, recipient := range []string{"account", "accessRole"} {
		p.Rules = []notifications.Rule{{ID: "bad", Scope: "all", Recipient: recipient, RecipientID: "missing"}}
		fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", recipient, core.JSON(map[string]any{"version": 1, "policy": p})), 400)
	}
	p = notifications.DefaultPolicy()
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "save", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "save", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM audit WHERE action='notification.policy.update'`).Scan(&count); err != nil || count != 1 {
		t.Fatal("policy save audit or replay", count, err)
	}
	execFixture(t, a, `UPDATE account_application_overrides SET application_id='clinic' WHERE user_id='notice-reader'`)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/notification-settings/recipients", "", ""), 403)
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/notification-settings/preview", "", preview), 403)
}
func TestNotificationChannelsPrivacyPaginationAndIsolation(t *testing.T) {
	a, admin, guardian := fileFixture(t)
	p := notifications.DefaultPolicy()
	p.Defaults.Bell = false
	p.Defaults.Popup = true
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/notification-settings", "popup-only", core.JSON(map[string]any{"version": 1, "policy": p})), 200)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,restricted,created_by,created_at) VALUES('secret','child','note','{"text":"protected-note"}','saved',1,'doctor',?)`, core.Now())
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('restricted','doctor','record.restrict','secret',?),('visible','doctor','visit.room_entry','child',?)`, core.Now(), core.Now())
	feed := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/notifications?limit=1", "", "")
	items := notificationFeedItems(t, feed)
	if strings.Contains(feed.Body.String(), "protected-note") || strings.Contains(feed.Body.String(), `"resource":"secret"`) {
		t.Fatal("protected source leaked", feed.Body.String())
	}
	if len(items) != 1 {
		t.Fatal(feed.Body.String())
	}
	first := items[0].(map[string]any)
	id := first["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/notifications/"+id+"/read", "no-bell", `{}`), 404)
	claim := fileJSON(t, a, guardian, "POST", "/api/v1/guardian/notifications/"+id+"/present", "", `{}`)
	fileStatus(t, claim, 200)
	if fileData(t, claim)["claimed"] != true {
		t.Fatal(claim.Body.String())
	}
	independentClaim := fileJSON(t, a, admin, "POST", "/api/v1/staff/notifications/"+id+"/present", "", `{}`)
	fileStatus(t, independentClaim, 200)
	if fileData(t, independentClaim)["claimed"] != true {
		t.Fatal("another account consumed this account's claim", independentClaim.Body.String())
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/notifications/read-all", "", `{}`), 200)
	var count int
	a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_reads WHERE user_id='guardian'`).Scan(&count)
	if count != 0 {
		t.Fatal("read-all acknowledged popup-only rows")
	}
	execFixture(t, a, `UPDATE bindings SET revoked_at=? WHERE guardian_id='guardian'`, core.Now())
	feed = fileJSON(t, a, guardian, "GET", "/api/v1/guardian/notifications?limit=40", "", "")
	remaining := notificationFeedItems(t, feed)
	if len(remaining) != 1 || remaining[0].(map[string]any)["action"] != "notification.policy.update" || remaining[0].(map[string]any)["resource"] != "notifications" {
		t.Fatal("binding revocation did not hide history", feed.Body.String())
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/notifications/"+id+"/present", "", `{}`), 404)
	var retained int
	a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_decisions WHERE user_id='guardian'`).Scan(&retained)
	if retained == 0 {
		t.Fatal("revocation erased persisted decision history")
	}
	history := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/history?limit=1", "", "")
	fileStatus(t, history, 200)
	if strings.Contains(history.Body.String(), "secret") || strings.Contains(history.Body.String(), "protected-note") {
		t.Fatal("history disclosed source", history.Body.String())
	}
	var decoded map[string]any
	if err := json.Unmarshal(history.Body.Bytes(), &decoded); err != nil {
		t.Fatal(err)
	}
}

func TestNotificationSelectedRecipientLookupReturnsOneHundredLabels(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "admin", "staff", []string{"*"})
	ids := []string{}
	for i := 0; i < 100; i++ {
		id := fmt.Sprintf("selected-%03d", i)
		ids = append(ids, id)
		execFixture(t, a, `INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES(?,'staff',?,?,'unused',?)`, id, id, id, core.Now())
	}
	w := fileJSON(t, a, admin, "GET", "/api/v1/staff/notification-settings/recipients?limit=100&offset=0&ids="+strings.Join(ids, ","), "", "")
	fileStatus(t, w, 200)
	data := fileData(t, w)
	if len(data["items"].([]any)) != 100 || data["hasMore"] != false {
		t.Fatal("selected-account labels were truncated", w.Body.String())
	}
}
