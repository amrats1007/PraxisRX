package store

import (
	"context"
	"path/filepath"
	"testing"
)

func TestVaccinationRecommendationRetirementRemovesRecordsAndReceipts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='vaccination-recommendations-retired-v1'`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','old')`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','[]','old')`,
		`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES
('plan-root','p','vaccination_recommendation','{"vaccineName":"Next"}','superseded','staff','old'),
('plan-old','p','vaccine_plan','{"vaccineName":"Older plan"}','saved','staff','old'),
('given','p','vaccination_history','{"vaccineName":"Given"}','saved','staff','old')`,
		`INSERT INTO records(id,patient_id,kind,body,status,source_id,created_by,created_at) VALUES('plan-child','p','vaccination_recommendation','{"vaccineName":"Next corrected"}','saved','plan-root','staff','old')`,
		`INSERT INTO record_restrictions(id,record_id,restricted,reason,actor_id,created_at) VALUES('restriction','plan-child',1,'private','staff','old')`,
		`INSERT INTO attachments(id,patient_id,record_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES
('plan-file','p','plan-child','staff','plan.png','image/png',1,'plan-blob','old'),
('kept-file','p','given','staff','card.png','image/png',1,'kept-blob','old')`,
		`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES
('staff','recommend','record.vaccination_recommendation','p','hash','{"id":"plan-root","kind":"vaccination_recommendation"}','old'),
('staff','revise-plan','record.update','plan-root','hash','{"id":"plan-child","kind":"vaccination_recommendation"}','old'),
('staff','encounter','record.vaccination_encounter','p','hash','{"history":{"id":"given"},"next":{"id":"plan-root"}}','old'),
('staff','history','record.vaccination_history','p','hash','{"id":"given","kind":"vaccination_history"}','old')`,
		`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('staff','recommend','["clinical.create"]'),('staff','history','["clinical.create"]')`,
		`INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('plan-event','staff','record.vaccination_recommendation','p','old'),('history-event','staff','record.vaccination_history','p','old')`,
		`INSERT INTO notification_reads(user_id,event_id,read_at) VALUES('staff','plan-event','old'),('staff','history-event','old')`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{"vaccinationHistoryFields":[],"vaccinationRecommendationFields":[{"id":"targetDate"}]}',3,'old')`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('notifications','{"rules":[{"scope":"event","target":"record.vaccination_recommendation"},{"scope":"category","target":"clinical"}]}',1,'old')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(statement, err)
		}
	}
	db.Close()
	for i := 0; i < 2; i++ {
		db, err = openAsPreLedger(context.Background(), path)
		if err != nil {
			t.Fatal(err)
		}
		for _, check := range []struct{ query, want string }{
			{`SELECT CAST(COUNT(*) AS TEXT) FROM records WHERE kind IN ('vaccination_recommendation','vaccine_plan')`, "0"},
			{`SELECT body FROM records WHERE id='given'`, `{"vaccineName":"Given"}`},
			{`SELECT CAST(COUNT(*) AS TEXT) FROM record_restrictions`, "0"},
			{`SELECT group_concat(id) FROM attachments`, "kept-file"},
			{`SELECT group_concat(blob_key) FROM pending_blob_deletions`, "plan-blob"},
			{`SELECT group_concat(command_key) FROM (SELECT command_key FROM commands ORDER BY command_key)`, "encounter,history"},
			{`SELECT group_concat(command_key) FROM command_permissions`, "history"},
			{`SELECT response FROM commands WHERE command_key='encounter'`, `{"history":{"id":"given"}}`},
			{`SELECT group_concat(id) FROM outbox`, "history-event"},
			{`SELECT group_concat(event_id) FROM notification_reads`, "history-event"},
			{`SELECT value FROM settings WHERE key='clinicalMasterData'`, `{"vaccinationHistoryFields":[]}`},
			{`SELECT CAST(version AS TEXT) FROM settings WHERE key='clinicalMasterData'`, "4"},
			{`SELECT value FROM settings WHERE key='notifications'`, `{"rules":[{"scope":"category","target":"clinical"}]}`},
			{`PRAGMA integrity_check`, "ok"},
		} {
			var got string
			if err := db.QueryRow(check.query).Scan(&got); err != nil || got != check.want {
				t.Fatalf("pass %d %s: %q != %q: %v", i, check.query, got, check.want, err)
			}
		}
		rows, err := db.Query(`PRAGMA foreign_key_check`)
		if err != nil {
			t.Fatal(err)
		}
		if rows.Next() || rows.Err() != nil {
			t.Fatal("foreign keys broken")
		}
		rows.Close()
		db.Close()
	}
}
