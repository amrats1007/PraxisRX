package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestNotificationBatchAndCursorCommitTogether(t *testing.T) {
	a := testApp(t)
	fileActor(t, a, "batch-reader", "staff", []string{"patients.read"})
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('batch-one','other','visit.room_entry','v',?),('batch-two','other','visit.room_exit','v',?)`, core.Now(), core.Now())
	execFixture(t, a, `CREATE TRIGGER reject_batch_cursor BEFORE UPDATE ON notification_cursors BEGIN SELECT RAISE(ABORT,'synthetic interrupted batch'); END`)
	actor := core.Actor{ID: "batch-reader", Portal: "staff", Permissions: []string{"patients.read"}}
	if _, err := a.processNotifications(t.Context(), actor); err == nil {
		t.Fatal("expected failed batch")
	}
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_decisions WHERE user_id='batch-reader'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("partial batch persisted: count=%d err=%v", count, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_unread WHERE user_id='batch-reader'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("partial unread index persisted: count=%d err=%v", count, err)
	}
	execFixture(t, a, `DROP TRIGGER reject_batch_cursor`)
	if _, err := a.processNotifications(t.Context(), actor); err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_decisions WHERE user_id='batch-reader'`).Scan(&count); err != nil || count != 2 {
		t.Fatalf("retry lost events: count=%d err=%v", count, err)
	}
}

func TestReadAllNotificationBatchRollsBackAfterFailure(t *testing.T) {
	a := testApp(t)
	enableFixtureNotifications(t, a)
	reader := fileActor(t, a, "read-batch", "staff", []string{"patients.read"})
	// Fixture events are dated in the past; the account must predate them.
	execFixture(t, a, `UPDATE users SET created_at='2026-01-01T00:00:00Z' WHERE id='read-batch'`)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('read-one','other','visit.room_entry','v','2026-10-24T08:00:00Z'),('read-two','other','visit.room_entry','v','2026-10-24T08:00:00Z'),('read-three','other','visit.room_entry','v','2026-10-24T08:00:00Z')`)
	execFixture(t, a, `CREATE TRIGGER reject_read_batch BEFORE INSERT ON notification_reads WHEN NEW.event_id='read-two' BEGIN SELECT RAISE(ABORT,'synthetic interrupted read batch'); END`)
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/notifications/read-all", "", `{}`), 500)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT count(*) FROM notification_reads WHERE user_id='read-batch'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("partial read batch persisted: %d %v", count, err)
	}
	execFixture(t, a, `DROP TRIGGER reject_read_batch`)
	w := fileJSON(t, a, reader, "POST", "/api/v1/staff/notifications/read-all", "", `{}`)
	fileStatus(t, w, 200)
	if fileData(t, w)["count"] != float64(3) {
		t.Fatal(w.Body.String())
	}
}

func TestUnreadQueryPlanUsesUnreadIndex(t *testing.T) {
	a := testApp(t)
	query, args := notificationRowsQuery(core.Actor{ID: "u", Portal: "staff", ApplicationLevels: map[string]int{"clinical": 1}}, true, true, 1000)
	rows, err := a.Engine.DB.Query("EXPLAIN QUERY PLAN "+query, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	indexed := false
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(detail, "SEARCH unread USING INDEX notification_unread_feed") {
			indexed = true
		}
		if detail == "SCAN d" || strings.HasPrefix(detail, "SCAN d USING ") {
			t.Errorf("unread query scans delivered archive: %s", detail)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if !indexed {
		t.Fatal("unread query did not use user/sequence index")
	}
}

func TestManagedUnreadTotalsRemainExactAcrossPagesRevocationAndRestoration(t *testing.T) {
	a := testApp(t)
	enableFixtureNotifications(t, a)
	reader := fileActor(t, a, "scoped-reader", "staff", []string{"*"})
	// Fixture events are dated in the past; the account must predate them.
	execFixture(t, a, `UPDATE users SET created_at='2026-01-01T00:00:00Z' WHERE id='scoped-reader'`)
	execFixture(t, a, `INSERT INTO account_application_access(user_id,version) VALUES('scoped-reader',1);
 INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('scoped-reader','visits',1),('scoped-reader','intake',1),('scoped-reader','clinical',1);
 WITH RECURSIVE n(x) AS(SELECT 0 UNION ALL SELECT x+1 FROM n WHERE x<607)
 INSERT INTO outbox(id,actor_id,action,resource,created_at) SELECT 'scope-'||x,'writer',CASE x%4 WHEN 2 THEN 'visit.room_entry' WHEN 3 THEN 'workday_rollover' ELSE 'visit.observations' END,'v-'||x,'2026-10-24T08:00:00Z' FROM n;
 INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) SELECT actor_id,id,action,resource,'synthetic','{}',created_at FROM outbox WHERE id LIKE 'scope-%' AND CAST(substr(id,7) AS INTEGER)%4<2;
 INSERT INTO command_applications(actor_id,command_key,applications) SELECT actor_id,command_key,CASE CAST(substr(command_key,7) AS INTEGER)%4 WHEN 0 THEN '["intake"]' ELSE '["clinical"]' END FROM commands WHERE actor_id='writer';`)
	feed := func(query string, want int) map[string]any {
		t.Helper()
		w := fileJSON(t, a, reader, "GET", "/api/v1/staff/notifications?limit=1&channel=bell"+query, "", "")
		fileStatus(t, w, 200)
		data := fileData(t, w)
		if data["unread"] != float64(want) {
			t.Fatalf("unread=%v want=%d", data["unread"], want)
		}
		return data
	}
	feed("", 608)
	execFixture(t, a, `UPDATE account_application_overrides SET level=0 WHERE user_id='scoped-reader' AND application_id='clinical'`)
	first := feed("", 456)
	feed("&before="+first["nextBefore"].(string), 456)
	execFixture(t, a, `UPDATE account_application_overrides SET level=0 WHERE user_id='scoped-reader' AND application_id='intake'`)
	feed("", 304)
	w := fileJSON(t, a, reader, "POST", "/api/v1/staff/notifications/read-all", "", `{}`)
	fileStatus(t, w, 200)
	if fileData(t, w)["count"] != float64(304) {
		t.Fatal("read-all crossed visibility boundary", w.Body.String())
	}
	feed("", 0)
	execFixture(t, a, `UPDATE account_application_overrides SET level=1 WHERE user_id='scoped-reader' AND application_id IN ('intake','clinical')`)
	feed("", 304)
}

func TestScopedUnreadNeverOverridesSpecialEventAuthorization(t *testing.T) {
	a := testApp(t)
	fileActor(t, a, "special-reader", "staff", []string{"patients.read", "queue.read"})
	user := core.Actor{ID: "special-reader", Portal: "staff", Permissions: []string{"patients.read", "queue.read"}, ApplicationLevels: map[string]int{"visits": 1, "intake": 1}}
	type fixtureEvent struct{ id, action, resource, apps string }
	events := []fixtureEvent{
		{"close", "data.close", `{"applicationId":"clinical","resourceType":"record","resourceId":"hidden"}`, `["intake"]`},
		{"open", "data.open", `{"applicationId":"clinical","resourceType":"record","resourceId":"hidden"}`, `["intake"]`},
		{"rollover", "workday_rollover", "workday", `["clinical"]`},
		{"policy", "notification.policy.update", "notifications", `["clinical"]`},
	}
	want := 0
	for i, item := range events {
		execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'writer',?,?,'2026-10-24T08:00:00Z')`, item.id, item.action, item.resource)
		execFixture(t, a, `INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('writer',?,?,?,'synthetic','{}','2026-10-24T08:00:00Z')`, item.id, item.action, item.resource)
		execFixture(t, a, `INSERT INTO command_applications(actor_id,command_key,applications) VALUES('writer',?,?)`, item.id, item.apps)
		execFixture(t, a, `INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) VALUES('special-reader',?,?,1,1,0,0,'delivered','','')`, item.id, i+1)
		_, visible, err := a.projectEvent(t.Context(), user, "writer", Event{ID: item.id, Action: item.action, Resource: item.resource, CreatedAt: "2026-10-24T08:00:00Z"})
		if err != nil {
			t.Fatal(err)
		}
		if visible {
			want++
		}
		got, err := a.scopedUnreadCount(t.Context(), user)
		if err != nil {
			t.Fatal(err)
		}
		fallback, err := a.notificationUnscopedUnreadRows(t.Context(), user, 0)
		if err != nil {
			t.Fatal(err)
		}
		for _, v := range fallback {
			_, ok, err := a.projectNotification(t.Context(), user, v.notificationSource)
			if err != nil {
				t.Fatal(err)
			}
			if ok {
				got++
			}
		}
		if got != want {
			t.Fatalf("%s optimized unread=%d full projection=%d", item.action, got, want)
		}
	}
}
