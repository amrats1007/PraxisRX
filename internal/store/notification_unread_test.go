package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestUnreadScopeMetadataFollowsSourceChanges(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "scopes.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	check := func(action string, scopes sql.NullString) {
		t.Helper()
		var gotAction string
		var gotScopes sql.NullString
		if err := db.QueryRow(`SELECT event_action,application_scopes FROM notification_unread WHERE user_id='u' AND event_id='event'`).Scan(&gotAction, &gotScopes); err != nil {
			t.Fatal(err)
		}
		if gotAction != action || gotScopes != scopes {
			t.Fatalf("metadata=(%q,%v) want=(%q,%v)", gotAction, gotScopes, action, scopes)
		}
	}
	null := sql.NullString{}
	clinical := sql.NullString{String: `["clinical"]`, Valid: true}
	intake := sql.NullString{String: `["intake"]`, Valid: true}
	exec(`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('u','staff','u','Synthetic','unused','now');
 INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) VALUES('u','event',1,1,1,0,0,'delivered','','')`)
	check("", null)
	exec(`INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('event','writer','visit.observations','v','now')`)
	check("visit.observations", null)
	exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('writer','key','visit.observations','v','hash','{}','now');
 INSERT INTO command_applications(actor_id,command_key,applications) VALUES('writer','key','["clinical"]')`)
	check("visit.observations", clinical)
	exec(`UPDATE command_applications SET applications='["intake"]' WHERE command_key='key'`)
	check("visit.observations", intake)
	exec(`DELETE FROM command_applications WHERE command_key='key'`)
	check("visit.observations", null)
	exec(`INSERT INTO command_applications(actor_id,command_key,applications) VALUES('writer','key','["clinical"]')`)
	check("visit.observations", clinical)
	exec(`UPDATE outbox SET action='workday_rollover' WHERE id='event'`)
	check("workday_rollover", null)
	exec(`UPDATE outbox SET action='visit.observations' WHERE id='event'`)
	check("visit.observations", clinical)
	exec(`DELETE FROM outbox WHERE id='event'`)
	check("", null)
	exec(`INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('event','writer','visit.observations','v','now')`)
	check("visit.observations", clinical)
	// Reads remove the derived row; undoing a read derives current metadata anew.
	exec(`INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('u','event','now');
 UPDATE command_applications SET applications='["intake"]' WHERE command_key='key';
 DELETE FROM notification_reads WHERE user_id='u' AND event_id='event'`)
	check("visit.observations", intake)
	// Bad legacy JSON must remain available to normal projection, not break the index.
	exec(`UPDATE command_applications SET applications='malformed' WHERE command_key='key'`)
	check("visit.observations", sql.NullString{String: "malformed", Valid: true})
}

func TestUnreadNotificationIndexTracksBothInsertionOrdersAndChanges(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "unread.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	count := func(want int) {
		t.Helper()
		var got int
		if err := db.QueryRow(`SELECT count(*) FROM notification_unread WHERE user_id='u'`).Scan(&got); err != nil || got != want {
			t.Fatalf("unread=%d want=%d err=%v", got, want, err)
		}
	}
	exec(`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('u','staff','u','Synthetic','unused','now')`)
	exec(`INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('u','read-first','now')`)
	exec(`INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) VALUES('u','unread',1,1,1,0,0,'delivered','',''),('u','read-first',2,1,1,0,0,'delivered','',''),('u','popup',3,1,0,1,0,'delivered','','')`)
	count(1)
	exec(`INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('u','unread','now')`)
	count(0)
	exec(`DELETE FROM notification_reads WHERE event_id='read-first'`)
	count(1)
	exec(`UPDATE notification_decisions SET bell=1 WHERE event_id='popup'`)
	count(2)
	exec(`UPDATE notification_decisions SET decision='suppressed' WHERE event_id='read-first'`)
	count(1)
	exec(`DELETE FROM notification_decisions WHERE event_id='popup'`)
	count(0)
	exec(`UPDATE notification_reads SET event_id='different' WHERE event_id='unread'`)
	count(1)
	exec(`UPDATE notification_reads SET event_id='unread' WHERE event_id='different'`)
	count(0)
}

func TestUnreadNotificationIndexBackfillsExistingHistoryOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-unread.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`DROP TRIGGER notification_unread_source_insert; DROP TRIGGER notification_unread_source_update; DROP TRIGGER notification_unread_source_delete; DROP TRIGGER notification_unread_command_insert; DROP TRIGGER notification_unread_command_update; DROP TRIGGER notification_unread_command_delete;
 DROP TABLE notification_unread; DELETE FROM data_migrations WHERE key IN ('notification-unread-index-v1','notification-unread-scopes-v1');
 INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('u','staff','u','Synthetic','unused','now');
 DROP TRIGGER IF EXISTS notification_decision_unread_insert;
 DROP TRIGGER IF EXISTS notification_read_unread_insert;
 INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('u','read','now');
 INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) VALUES('u','read',1,1,1,0,0,'delivered','',''),('u','unread',2,1,1,0,0,'delivered','','');`)
	if err != nil {
		db.Close()
		t.Fatal(err)
	}
	db.Close()
	for i := 0; i < 2; i++ {
		db, err = openAsPreLedger(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var count int
		err = db.QueryRow(`SELECT count(*) FROM notification_unread WHERE user_id='u' AND event_id='unread' AND seq=2`).Scan(&count)
		db.Close()
		if err != nil || count != 1 {
			t.Fatalf("backfill count=%d err=%v", count, err)
		}
	}
}
