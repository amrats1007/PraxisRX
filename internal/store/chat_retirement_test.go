package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func TestFreshDatabaseHasNoConversationStorage(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	assertConversationStorageRetired(t, db)
	var pending int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name='pending_blob_deletions'`).Scan(&pending); err != nil || pending != 0 {
		t.Fatalf("fresh installation has a blob cleanup queue: %d %v", pending, err)
	}
}

func assertConversationStorageRetired(t *testing.T, db *sql.DB) {
	t.Helper()
	var count int
	if err := db.QueryRow(`PRAGMA foreign_keys`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("foreign keys were disabled: %d %v", count, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name IN ('chat_threads','chat_members','messages','chat_reads','chat_sequence','message_thread','messages_sequence_unique','messages_thread_sequence','chat_destination','messages_saved_sequence')`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("conversation schema remains: %d %v", count, err)
	}
	var schema string
	if err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE name='attachments'`).Scan(&schema); err != nil || strings.Contains(schema, "thread_id") {
		t.Fatalf("attachment schema retains thread association: %s %v", schema, err)
	}
	rows, err := db.Query(`PRAGMA foreign_key_check`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	if rows.Next() {
		t.Fatal("migration left broken foreign keys")
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
}

// The historical schema lives only in this fixture so current startup cannot
// recreate conversations, including when upgrading a clinic before read tracking.
const historicalConversationSchema = `
CREATE TABLE IF NOT EXISTS chat_threads(id TEXT PRIMARY KEY,title TEXT NOT NULL,guardian_id TEXT REFERENCES users(id),patient_id TEXT REFERENCES patients(id),created_by TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chat_members(thread_id TEXT NOT NULL REFERENCES chat_threads(id),user_id TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(thread_id,user_id));
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,thread_id TEXT NOT NULL REFERENCES chat_threads(id),actor_id TEXT NOT NULL REFERENCES users(id),body TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS message_thread ON messages(thread_id,created_at);`

func conversationRetirementFixture(t *testing.T, withReadTracking bool) (string, map[string]string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "legacy.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(query); err != nil {
			t.Fatalf("fixture failed: %s: %v", query, err)
		}
	}
	exec(historicalConversationSchema)
	// Fresh schema has already removed this column; old clinics still have it.
	var hasThread int
	if err := db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('attachments') WHERE name='thread_id'`).Scan(&hasThread); err != nil {
		t.Fatal(err)
	}
	if hasThread == 0 {
		exec(`ALTER TABLE attachments ADD COLUMN thread_id TEXT REFERENCES chat_threads(id)`)
	}
	exec(`DELETE FROM data_migrations WHERE key='conversations-feature-retired-v1';
INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["patients.read","chat.use","applications.chat.open"]','old'),('other','staff','other','Other','hash','["patients.read"]','old');
INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) VALUES('old-chat-session','staff','csrf','later','old'),('other-session','other','csrf','later','old');
INSERT INTO patients(id,name,created_at) VALUES('p','Child','old');
INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('r','p','note','{"text":"Retain this clinical note","provenance":{"threadId":"thread","messageId":"message"}}','staff','old'),('external-record','p','test_result','{"result":"retained"}','staff','old');
INSERT INTO test_orders(id,patient_id,name,category,created_at) VALUES('order','p','Test','lab','old');
INSERT INTO chat_threads(id,title,patient_id,created_by,created_at) VALUES('thread','Private','p','staff','old');
INSERT INTO chat_members(thread_id,user_id) VALUES('thread','staff');
INSERT INTO messages(id,thread_id,actor_id,body,created_at) VALUES('message','thread','staff','Private body','old');
INSERT INTO attachments(id,patient_id,record_id,test_order_id,thread_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES
 ('chat-file','p',NULL,NULL,'thread','staff','chat.pdf','application/pdf',10,'chat-blob','old'),
 ('shared-chat-file','p',NULL,NULL,'thread','staff','shared.pdf','application/pdf',10,'shared-print-blob','old'),
 ('clinical-file','p','r',NULL,'thread','staff','clinical.pdf','application/pdf',11,'clinical-blob','old'),
 ('test-file','p',NULL,'order','thread','staff','test.pdf','application/pdf',12,'test-blob','old'),
 ('external-file','p',NULL,NULL,'thread','staff','external.pdf','application/pdf',13,'external-blob','old'),
 ('proof-file','p',NULL,NULL,'thread','staff','proof.pdf','application/pdf',14,'proof-blob','old'),
 ('ordinary-file','p',NULL,NULL,NULL,'staff','ordinary.pdf','application/pdf',15,'ordinary-blob','old');
INSERT INTO external_results(id,patient_id,name,category,result,record_id,created_by,created_at) VALUES('external','p','External test','lab','{}','external-record','staff','old');
INSERT INTO external_result_files(attachment_id,external_result_id) VALUES('external-file','external');
INSERT INTO payment_reports(id,patient_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,proof_id,created_by,created_at) VALUES('report','p',100,'bank','{}','ref','old','proof-file','staff','old');
INSERT INTO print_templates(id,name,body,created_at) VALUES('template','Retained','{}','old');
INSERT INTO print_artifacts(id,patient_id,record_id,template_id,template_version,record_version,hash,blob_key,created_by,created_at) VALUES('printed','p','r','template',1,1,'hash','shared-print-blob','staff','old');
INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('chat-audit','staff','chat.message','thread','old','request');
INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('chat',1,2,'staff','old'),('clinical',0,1,'staff','old');
INSERT INTO access_roles(id,name_ar,version) VALUES('role','role',1);
INSERT INTO access_role_grants(role_id,application_id,level) VALUES('role','chat',3),('role','clinical',2);
INSERT INTO account_application_access(user_id,role_id,version) VALUES('staff','role',1);
INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('staff','chat',5),('staff','patients',2);
INSERT INTO system_roles(id,version) VALUES('doctor',2),('assistant',2),('guardian',2);
INSERT INTO system_role_customizations(role_id) VALUES('guardian');
INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','chat',3),('doctor','patients',2),('assistant','patients',2),('guardian','guardian-chat',1),('guardian','guardian-children',1);
INSERT INTO system_role_definitions(id,base_role,name_ar,version) VALUES('custom','doctor','Custom doctor',2);
INSERT INTO custom_system_role_grants(role_id,application_id,level) VALUES('custom','chat',3),('custom','patients',1);
INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('doctor','doctor/clinical','patients',2),('doctor','doctor/patient-file','chat',3),('assistant','reception/chat','patients',3);
INSERT INTO custom_system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('custom','doctor/patient-file','patients',1),('custom','doctor/patient-file','chat',3);
INSERT INTO settings(key,value,updated_at) VALUES('notifications','{"enabled":true,"rules":[{"id":"chat-event","scope":"event","target":"chat.message"},{"id":"chat-category","scope":"category","target":"chat"},{"id":"ordinary","scope":"event","target":"record.create"}]}','old');
INSERT INTO notification_policy_versions(version,from_seq,policy,created_at) SELECT 1,1,value,'old' FROM settings WHERE key='notifications';
INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('staff','chat','chat.message','thread','hash','{"body":"Private body"}','old'),('staff','file','attachment.upload','chat-file','hash','{"attachmentId":"chat-file"}','old'),('staff','ordinary','record.create','r','hash','{"retained":true}','old');
INSERT INTO command_applications(actor_id,command_key,applications) VALUES('staff','chat','["chat"]'),('staff','file','["attachments","chat"]'),('staff','ordinary','["clinical","chat"]');
INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('staff','chat','["chat.use"]'),('staff','ordinary','["clinical.read|chat.use","applications.chat.open"]');
INSERT INTO command_access(actor_id,command_key,levels,resources) VALUES('staff','chat','{"chat":3}','[{"applicationId":"chat","resourceId":"thread"}]'),('staff','ordinary','{"clinical":2,"chat":3}','[]');
INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('chat-event','staff','chat.message','thread','old'),('file-event','staff','attachment.upload','chat-file','old'),('clinical-event','staff','record.create','r','old');
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT 'staff',id,seq,1,1,0,0,'delivered','','' FROM outbox;
INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('staff','chat-event','old');
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) VALUES('staff','orphan-chat-event',100,1,1,0,0,'delivered','','');
UPDATE notification_unread SET event_action='chat.message' WHERE event_id='orphan-chat-event';`)
	for _, table := range []string{"system_role_scope_grants", "custom_system_role_scope_grants"} {
		role := "doctor"
		if table == "custom_system_role_scope_grants" {
			role = "custom"
		}
		for _, scope := range []string{"doctor/chat", "reception/chat", "administration/chat"} {
			for _, app := range []string{"patients", "guardians", "visits", "chat", "attachments", "clinical"} {
				if _, err := db.Exec(`INSERT INTO `+table+`(role_id,scope_id,application_id,level) VALUES(?,?,?,3)`, role, scope, app); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	if withReadTracking {
		exec(`ALTER TABLE messages ADD COLUMN sequence INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX messages_sequence_unique ON messages(sequence) WHERE sequence>0;
CREATE INDEX messages_thread_sequence ON messages(thread_id,sequence DESC);
CREATE TABLE IF NOT EXISTS chat_reads(thread_id TEXT NOT NULL REFERENCES chat_threads(id),user_id TEXT NOT NULL REFERENCES users(id),last_read_sequence INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(thread_id,user_id));
CREATE TABLE IF NOT EXISTS chat_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1),value INTEGER NOT NULL);
INSERT OR REPLACE INTO chat_sequence(singleton,value) VALUES(1,1);
INSERT INTO chat_reads(thread_id,user_id,last_read_sequence) VALUES('thread','staff',1);
CREATE TRIGGER messages_saved_sequence AFTER INSERT ON messages WHEN NEW.sequence=0 BEGIN UPDATE chat_sequence SET value=value+1 WHERE singleton=1; UPDATE messages SET sequence=(SELECT value FROM chat_sequence WHERE singleton=1) WHERE id=NEW.id; END;`)
	} else {
		exec(`DROP TABLE IF EXISTS chat_reads; DROP TABLE IF EXISTS chat_sequence`)
	}
	preserved := conversationPreservedData(t, db)
	return path, preserved
}

func conversationPreservedData(t *testing.T, db *sql.DB) map[string]string {
	t.Helper()
	result := map[string]string{}
	for _, table := range []string{"patients", "records", "test_orders", "attachments", "external_results", "external_result_files", "payment_reports", "print_artifacts", "audit", "notification_policy_versions"} {
		query := `SELECT * FROM ` + table + ` ORDER BY rowid`
		if table == "attachments" {
			query = `SELECT id,patient_id,record_id,test_order_id,uploaded_by,name,media_type,size,blob_key,created_at FROM attachments WHERE id NOT IN ('chat-file','shared-chat-file') ORDER BY rowid`
		}
		rows, err := db.Query(query)
		if err != nil {
			t.Fatal(err)
		}
		columns, err := rows.Columns()
		if err != nil {
			t.Fatal(err)
		}
		var all strings.Builder
		for rows.Next() {
			values, targets := make([]any, len(columns)), make([]any, len(columns))
			for i := range values {
				targets[i] = &values[i]
			}
			if err := rows.Scan(targets...); err != nil {
				t.Fatal(err)
			}
			encoded, err := json.Marshal(values)
			if err != nil {
				t.Fatal(err)
			}
			all.Write(encoded)
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		rows.Close()
		result[table] = all.String()
	}
	return result
}

func TestConversationRetirementPreservesClinicalResultsFinanceAndForeignKeys(t *testing.T) {
	for _, withReads := range []bool{false, true} {
		t.Run(fmt.Sprint("read-tracking=", withReads), func(t *testing.T) {
			path, preserved := conversationRetirementFixture(t, withReads)
			for reopen := 0; reopen < 2; reopen++ {
				db, err := Open(context.Background(), path)
				if err != nil {
					t.Fatal(err)
				}
				assertConversationStorageRetired(t, db)
				for _, roleID := range []string{"doctor", "assistant", "guardian", "custom"} {
					role, err := core.ReadSystemRole(t.Context(), db, roleID)
					if err != nil {
						t.Fatalf("read migrated role %s: %v", roleID, err)
					}
					if err := core.ValidateApplicationScopes(role.ApplicationScopes); roleID != "guardian" && err != nil {
						t.Fatalf("invalid migrated role %s scopes: %v", roleID, err)
					}
					if _, exists := role.Levels["guardian-chat"]; exists {
						t.Fatalf("guardian conversation grant survived in %s", roleID)
					}
					if roleID == "assistant" && (role.ApplicationScopesConfigured || role.ApplicationScopes["reception/reception"]["patients"] != 2) {
						t.Fatal("retired-only scopes blocked ordinary reception role defaults")
					}
				}
				for table, got := range conversationPreservedData(t, db) {
					if got != preserved[table] {
						t.Fatalf("retirement changed ordinary %s", table)
					}
				}
				for _, query := range []string{
					`SELECT COUNT(*) FROM attachments WHERE id IN ('chat-file','shared-chat-file')`,
					`SELECT COUNT(*) FROM commands WHERE command_key IN ('chat','file')`,
					`SELECT COUNT(*) FROM outbox WHERE id IN ('chat-event','file-event')`,
					`SELECT COUNT(*) FROM notification_decisions WHERE event_id IN ('chat-event','file-event')`,
					`SELECT COUNT(*) FROM notification_reads WHERE event_id IN ('chat-event','file-event')`,
					`SELECT COUNT(*) FROM notification_unread WHERE event_id IN ('chat-event','file-event')`,
					`SELECT COUNT(*) FROM notification_decisions WHERE event_id='orphan-chat-event'`,
					`SELECT COUNT(*) FROM notification_unread WHERE event_id='orphan-chat-event'`,
					`SELECT COUNT(*) FROM application_access WHERE application_id='chat'`,
					`SELECT COUNT(*) FROM access_role_grants WHERE application_id='chat'`,
					`SELECT COUNT(*) FROM account_application_overrides WHERE application_id='chat'`,
					`SELECT COUNT(*) FROM system_role_grants WHERE application_id IN ('chat','guardian-chat')`,
					`SELECT COUNT(*) FROM custom_system_role_grants WHERE application_id IN ('chat','guardian-chat')`,
					`SELECT COUNT(*) FROM system_role_scope_grants WHERE application_id IN ('chat','guardian-chat') OR scope_id LIKE '%/chat'`,
					`SELECT COUNT(*) FROM custom_system_role_scope_grants WHERE application_id IN ('chat','guardian-chat') OR scope_id LIKE '%/chat'`,
					`SELECT COUNT(*) FROM sessions WHERE token_hash='old-chat-session'`,
					`SELECT COUNT(*) FROM data_migrations WHERE key IN ('unified-chat-v1','notification-unread-chat-projection-v1')`,
				} {
					var count int
					if err := db.QueryRow(query).Scan(&count); err != nil || count != 0 {
						t.Fatalf("retired data remains: %s count=%d err=%v", query, count, err)
					}
				}
				for query, want := range map[string]int{
					`SELECT COUNT(*) FROM attachments`:                                                                                                                   5,
					`SELECT COUNT(*) FROM pending_blob_deletions WHERE blob_key='chat-blob'`:                                                                             1,
					`SELECT COUNT(*) FROM pending_blob_deletions`:                                                                                                        1,
					`SELECT COUNT(*) FROM commands WHERE command_key='ordinary' AND response='{"retained":true}'`:                                                        1,
					`SELECT COUNT(*) FROM command_applications WHERE command_key='ordinary' AND applications='["clinical"]'`:                                             1,
					`SELECT COUNT(*) FROM command_permissions WHERE command_key='ordinary' AND requirements='["clinical.read"]'`:                                         1,
					`SELECT COUNT(*) FROM command_access WHERE command_key='ordinary' AND levels='{"clinical":2}'`:                                                       1,
					`SELECT COUNT(*) FROM notification_unread WHERE event_id='clinical-event'`:                                                                           1,
					`SELECT COUNT(*) FROM sessions WHERE token_hash='other-session'`:                                                                                     1,
					`SELECT COUNT(*) FROM users WHERE id='staff' AND permissions='["patients.read"]'`:                                                                    1,
					`SELECT COUNT(*) FROM settings,json_each(settings.value,'$.rules') r WHERE settings.key='notifications' AND json_extract(r.value,'$.id')='ordinary'`: 1,
					`SELECT COUNT(*) FROM settings,json_each(settings.value,'$.rules') r WHERE settings.key='notifications'`:                                             1,
				} {
					var got int
					if err := db.QueryRow(query).Scan(&got); err != nil || got != want {
						t.Fatalf("preservation query %s got=%d want=%d err=%v", query, got, want, err)
					}
				}
				db.Close()
			}
		})
	}
}

func TestNotificationFallbackIndexUpgradesWithoutRetiredSources(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-index.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`DROP INDEX notification_unread_fallback;
CREATE INDEX notification_unread_fallback ON notification_unread(user_id,seq DESC) WHERE event_action IN ('notification.policy.update','holiday.calendar.changed','data.close','data.open','workday_rollover','attachment.upload') OR event_action LIKE 'chat.%' OR CASE WHEN json_valid(application_scopes) THEN COALESCE(json_array_length(application_scopes),0)=0 ELSE 1 END;
DELETE FROM data_migrations WHERE key='notification-unread-fallback-v2';
INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('u','staff','u','Synthetic','unused','now');
INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('file','writer','attachment.upload','','now'),('clinical','writer','record.create','patient','now');
INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) SELECT actor_id,id,action,resource,'hash','{}',created_at FROM outbox;
INSERT INTO command_applications(actor_id,command_key,applications) VALUES('writer','file','["attachments"]'),('writer','clinical','["clinical"]');
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT 'u',id,seq,1,1,0,0,'delivered','','' FROM outbox;`)
	db.Close()
	if err != nil {
		t.Fatal(err)
	}
	for reopen := 0; reopen < 2; reopen++ {
		db, err = Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var schema string
		if err := db.QueryRow(`SELECT sql FROM sqlite_master WHERE name='notification_unread_fallback'`).Scan(&schema); err != nil || strings.Contains(schema, "chat") {
			t.Fatalf("fallback index retains retired source predicate: %s %v", schema, err)
		}
		var count int
		err = db.QueryRow(`SELECT COUNT(*) FROM notification_unread INDEXED BY notification_unread_fallback WHERE user_id='u' AND (` + notifications.UnscopedUnreadPredicate + `)`).Scan(&count)
		db.Close()
		if err != nil || count != 1 {
			t.Fatalf("ordinary attachment fallback count=%d want=1 err=%v", count, err)
		}
	}
}

func TestConversationRetirementPairsEqualTimestampUploadEvents(t *testing.T) {
	for _, chatFirst := range []bool{true, false} {
		t.Run(fmt.Sprint("chat-first=", chatFirst), func(t *testing.T) {
			path, _ := conversationRetirementFixture(t, false)
			db, err := sql.Open("sqlite", path+"?_pragma=foreign_keys(1)")
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { db.Close() })
			firstFile, secondFile := "chat-file", "clinical-file"
			retiredKey, retainedKey := "file", "sibling-upload"
			retiredEvent, retainedEvent := "file-event", "sibling-upload-event"
			if !chatFirst {
				firstFile, secondFile = secondFile, firstFile
				retiredKey, retainedKey = retainedKey, retiredKey
				retiredEvent, retainedEvent = retainedEvent, retiredEvent
			}
			// Uploads historically used the patient as their resource. The only
			// distinction between these events is their stable insertion ordinal.
			if _, err := db.Exec(`UPDATE commands SET resource='p',response=? WHERE command_key='file'`, fmt.Sprintf(`{"id":%q}`, firstFile)); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('staff','sibling-upload','attachment.upload','p','hash',?,'old')`, fmt.Sprintf(`{"id":%q}`, secondFile)); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`UPDATE outbox SET resource='p' WHERE id='file-event';
INSERT INTO command_applications(actor_id,command_key,applications) VALUES('staff','sibling-upload','["attachments"]');
INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('staff','file','["attachments.upload"]'),('staff','sibling-upload','["attachments.upload"]');
INSERT INTO command_access(actor_id,command_key,levels,resources) VALUES('staff','file','{"attachments":2}','[]'),('staff','sibling-upload','{"attachments":2}','[]');
INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('sibling-upload-event','staff','attachment.upload','p','old');
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT 'staff',id,seq,1,1,0,0,'delivered','','' FROM outbox WHERE id='sibling-upload-event';
INSERT INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en) SELECT 'other',id,seq,1,1,0,0,'delivered','','' FROM outbox WHERE id IN ('file-event','sibling-upload-event');`); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('staff',?,'old')`, retainedEvent); err != nil {
				t.Fatal(err)
			}
			db.Close()
			for reopen := 0; reopen < 2; reopen++ {
				db, err = Open(t.Context(), path)
				if err != nil {
					t.Fatal(err)
				}
				for _, item := range []struct {
					table, column, retired, retained string
					wantRetained                     int
				}{
					{"commands", "command_key", retiredKey, retainedKey, 1},
					{"command_applications", "command_key", retiredKey, retainedKey, 1},
					{"command_permissions", "command_key", retiredKey, retainedKey, 1},
					{"command_access", "command_key", retiredKey, retainedKey, 1},
					{"outbox", "id", retiredEvent, retainedEvent, 1},
					{"notification_decisions", "event_id", retiredEvent, retainedEvent, 2},
					{"notification_reads", "event_id", retiredEvent, retainedEvent, 1},
					{"notification_unread", "event_id", retiredEvent, retainedEvent, 1},
				} {
					var retired, retained int
					if err := db.QueryRow(`SELECT COUNT(*) FROM `+item.table+` WHERE `+item.column+`=?`, item.retired).Scan(&retired); err != nil {
						t.Fatal(err)
					}
					if err := db.QueryRow(`SELECT COUNT(*) FROM `+item.table+` WHERE `+item.column+`=?`, item.retained).Scan(&retained); err != nil {
						t.Fatal(err)
					}
					if retired != 0 || retained != item.wantRetained {
						t.Fatalf("%s upload pairing removed=%d want=0 retained=%d want=%d", item.table, retired, retained, item.wantRetained)
					}
				}
				db.Close()
			}
		})
	}
}
