package store

import (
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/notifications"
)

func TestChatUnreadProjectionIndexUpgradesExistingDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "existing-chat-unread.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`DROP INDEX notification_unread_fallback;
 CREATE INDEX notification_unread_fallback ON notification_unread(user_id,seq DESC) WHERE event_action IN ('notification.policy.update','holiday.calendar.changed','data.close','data.open','workday_rollover') OR CASE WHEN json_valid(application_scopes) THEN COALESCE(json_array_length(application_scopes),0)=0 ELSE 1 END;
 DELETE FROM data_migrations WHERE key='notification-unread-chat-projection-v1';
 INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('u','staff','u','Synthetic','unused','now');
 INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('chat','writer','chat.message','thread','now'),('file','writer','attachment.upload','','now'),('clinical','writer','record.create','patient','now');
 INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) SELECT actor_id,id,action,resource,'hash','{}',created_at FROM outbox;
 INSERT INTO command_applications(actor_id,command_key,applications) VALUES('writer','chat','["chat"]'),('writer','file','["attachments","chat"]'),('writer','clinical','["clinical"]');
 INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT 'u',id,seq,1,1,0,0,'delivered','','' FROM outbox;`)
	db.Close()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		db, err = Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		// The live fallback query must remain indexable after an upgrade, while
		// scoped clinical rows stay in their ordinary authorization aggregate.
		var count int
		err = db.QueryRow(`SELECT COUNT(*) FROM notification_unread INDEXED BY notification_unread_fallback WHERE user_id='u' AND (` + notifications.UnscopedUnreadPredicate + `)`).Scan(&count)
		db.Close()
		if err != nil || count != 2 {
			t.Fatalf("projection index count=%d want=2 err=%v", count, err)
		}
	}
}
