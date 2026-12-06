package store

import (
	"path/filepath"
	"testing"
)

func TestOpenRemovesNotificationsFromBeforeAccountCreation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`
INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('g','guardian','g','g','x','2026-11-27T10:00:00.5Z');
INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('old','a','holiday.calendar.changed','availability','2026-10-26T03:04:00Z'),('same-second','a','holiday.calendar.changed','availability','2026-11-27T10:00:00Z'),('new','a','holiday.calendar.changed','availability','2026-11-27T10:00:01Z');
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT 'g',id,seq,1,1,0,0,'delivered','','' FROM outbox;
DELETE FROM data_migrations WHERE key='notification-account-start-v1';`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for table, want := range map[string]string{"notification_decisions": "new", "notification_unread": "new"} {
		var count int
		var kept string
		if err := db.QueryRow(`SELECT COUNT(*),MAX(event_id) FROM `+table+` WHERE user_id='g'`).Scan(&count, &kept); err != nil || count != 1 || kept != want {
			t.Fatalf("%s kept %d rows (%s): %v", table, count, kept, err)
		}
	}
}
