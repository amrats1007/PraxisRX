package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"path/filepath"
	"reflect"
	"testing"
)

func clinicalLegacyFixture(t *testing.T) (string, *sql.DB) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='clinical-direct-save-v1'`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES
		 ('sign','staff','sign','Sign','retained','["clinical.sign"]','old'),
		 ('edit','staff','edit','Edit','retained','["clinical.write","clinical.sign","results.read"]','old'),
		 ('read','staff','read','Read','retained','["clinical.read"]','old'),
		 ('wildcard','staff','wildcard','All','retained','["*"]','old'),
		 ('guardian','guardian','guardian','Guardian','retained','["clinical.sign"]','old')`,
		`INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) SELECT id,id,'csrf','later','old' FROM users`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','old'),('other','Other','old')`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES
		 ('v1','p','consult','normal','2030-01-01T09:00:00Z','2030-01-01T09:00:00Z',1,'[]','old'),
		 ('v2','p','consult','normal','2030-01-01T09:00:00Z','2030-01-01T09:00:00Z',2,'[]','old')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,status,restricted,source_id,version,created_by,created_at) VALUES
		 ('old','p','v1','note','{"text":"original"}','signed',0,NULL,4,'sign','old'),
		 ('replacement','p','v1','note','{"text":"correction"}','signed',0,'old',1,'sign','new'),
		 ('cross-visit','p','v2','note','{"text":"other visit"}','signed',0,'replacement',1,'sign','new'),
		 ('private','p','v1','note','{"text":"private"}','draft',0,NULL,2,'sign','old'),
		 ('removed-parent','p','v1','vaccination','{"nextDueDate":"2030-01-02"}','signed',0,NULL,2,'sign','old'),
		 ('removed','p','v1','vaccination','{"nextDueDate":"2030-01-02"}','superseded',0,'removed-parent',3,'sign','old'),
		 ('external','p','v1','external_result','{"value":"captured"}','draft',0,NULL,1,'sign','old'),
		 ('external-reviewed','p','v2','external_result','{"value":"reviewed"}','signed',0,NULL,1,'sign','old')`,
		`INSERT INTO test_orders(id,patient_id,visit_id,name,category,status,result,version,created_at) VALUES
		 ('pending','p','v1','CBC','lab','resulted','{"value":"pending"}',3,'old'),
		 ('received','p','v2','Hb','lab','result_received','{"value":"received"}',2,'old'),
		 ('reviewed','p','v1','CRP','lab','reviewed','{"value":"reviewed"}',4,'old'),
		 ('ordered','p','v2','New','lab','ordered','',1,'old')`,
		`INSERT INTO external_results(id,patient_id,visit_id,name,category,result,status,record_id,created_by,created_at) VALUES
		 ('e1','p','v1','CBC','lab','{"value":"captured"}','captured','external','sign','old'),
		 ('e2','p','v2','Hb','lab','{"value":"reviewed"}','reviewed_signed','external-reviewed','sign','old')`,
		`INSERT INTO attachments(id,patient_id,record_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES('file','p','old','sign','original.pdf','application/pdf',12,'retained-file','old')`,
		`INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('template','Note','{}','published',1,'old')`,
		`INSERT INTO print_artifacts(id,patient_id,record_id,template_id,template_version,record_version,hash,blob_key,created_by,created_at) VALUES('pdf','p','old','template',1,4,'retained-hash','retained-pdf','sign','old')`,
		`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('sign','retired','record.sign','old','hash','{"signed":true}','old'),('edit','mixed','record.amend','old','hash','{"retained":true}','old')`,
		`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('sign','retired','["clinical.sign"]'),('edit','mixed','["clinical.write|clinical.sign","clinical.sign","results.read"]')`,
		`INSERT INTO command_applications(actor_id,command_key,applications) VALUES('sign','retired','["clinical"]'),('edit','mixed','["clinical"]')`,
		`INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('audit','sign','record.sign','old','old','request')`,
		`INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('event','sign','record.sign','old','old')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatalf("fixture: %s: %v", statement, err)
		}
	}
	return path, db
}

func directSaveSnapshot(t *testing.T, db *sql.DB, query string) string {
	t.Helper()
	rows, err := db.Query(query)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	columns, err := rows.Columns()
	if err != nil {
		t.Fatal(err)
	}
	var result [][]any
	for rows.Next() {
		values, targets := make([]any, len(columns)), make([]any, len(columns))
		for i := range values {
			targets[i] = &values[i]
		}
		if err := rows.Scan(targets...); err != nil {
			t.Fatal(err)
		}
		result = append(result, values)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	// SQLite driver values consist only of JSON-safe strings, integers and nil.
	encoded, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	return string(encoded)
}

func TestClinicalDirectSaveMigrationPreservesContentPrivacyAndAuthority(t *testing.T) {
	path, db := clinicalLegacyFixture(t)
	queries := []string{
		`SELECT id,patient_id,visit_id,kind,body,source_id,version,created_by,created_at FROM records ORDER BY id`,
		`SELECT * FROM visits ORDER BY id`, `SELECT * FROM attachments`, `SELECT * FROM print_artifacts`,
		`SELECT * FROM commands ORDER BY command_key`, `SELECT * FROM audit`, `SELECT * FROM outbox`,
		`SELECT * FROM command_applications ORDER BY command_key`,
		`SELECT id,password_hash FROM users ORDER BY id`,
	}
	preserved := make([]string, len(queries))
	for i, query := range queries {
		preserved[i] = directSaveSnapshot(t, db, query)
	}
	db.Close()
	var migratedSnapshot []string
	for reopen := 0; reopen < 2; reopen++ {
		var err error
		db, err = openAsPreLedger(context.Background(), path)
		if err != nil {
			t.Fatal(err)
		}
		for i, query := range queries {
			if got := directSaveSnapshot(t, db, query); got != preserved[i] {
				t.Fatalf("changed %s: %s", query, got)
			}
		}
		for _, item := range []struct{ query, want string }{
			{`SELECT status FROM records WHERE id='old'`, "superseded"},
			{`SELECT status FROM records WHERE id='replacement'`, "saved"},
			{`SELECT status FROM records WHERE id='cross-visit'`, "saved"},
			{`SELECT status FROM records WHERE id='removed'`, "superseded"},
			{`SELECT status FROM records WHERE id='removed-parent'`, "superseded"},
			{`SELECT status FROM records WHERE id='private'`, "saved"},
			{`SELECT CAST(restricted AS TEXT) FROM records WHERE id='private'`, "1"},
			{`SELECT CAST(restricted AS TEXT) FROM records WHERE id='external'`, "1"},
			{`SELECT status FROM external_results WHERE id='e2'`, "captured"},
			{`SELECT status FROM test_orders WHERE id='received'`, "resulted"},
			{`SELECT status FROM test_orders WHERE id='reviewed'`, "resulted"},
			{`SELECT CAST(restricted AS TEXT) FROM test_orders WHERE id='pending'`, "1"},
			{`SELECT CAST(restricted AS TEXT) FROM test_orders WHERE id='received'`, "1"},
			{`SELECT CAST(restricted AS TEXT) FROM test_orders WHERE id='reviewed'`, "0"},
			{`SELECT status FROM test_orders WHERE id='ordered'`, "ordered"},
			{`SELECT permissions FROM users WHERE id='sign'`, `["visits.finish","results.read"]`},
			{`SELECT permissions FROM users WHERE id='edit'`, `["clinical.write","results.read","visits.finish"]`},
			{`SELECT permissions FROM users WHERE id='read'`, `["clinical.read"]`},
			{`SELECT permissions FROM users WHERE id='wildcard'`, `["*"]`},
			{`SELECT permissions FROM users WHERE id='guardian'`, `[]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='retired'`, `["retired.clinical-approval"]`},
			{`SELECT requirements FROM command_permissions WHERE command_key='mixed'`, `["clinical.write","retired.clinical-approval","results.read"]`},
			{`SELECT CAST(COUNT(*) AS TEXT) FROM sessions WHERE user_id IN ('sign','edit','guardian')`, "0"},
			{`SELECT CAST(COUNT(*) AS TEXT) FROM sessions WHERE user_id IN ('read','wildcard')`, "2"},
		} {
			var got string
			if err := db.QueryRow(item.query).Scan(&got); err != nil || got != item.want {
				t.Fatalf("%s = %q want %q: %v", item.query, got, item.want, err)
			}
		}
		rows, err := db.Query(`PRAGMA foreign_key_check`)
		if err != nil {
			t.Fatal(err)
		}
		if rows.Next() || rows.Err() != nil {
			t.Fatal("migration broke foreign keys")
		}
		rows.Close()
		snapshot := []string{}
		for _, table := range []string{"records", "test_orders", "external_results", "users", "sessions", "command_permissions", "data_migrations"} {
			snapshot = append(snapshot, directSaveSnapshot(t, db, `SELECT * FROM `+table+` ORDER BY rowid`))
		}
		if reopen == 0 {
			migratedSnapshot = snapshot
		} else if !reflect.DeepEqual(migratedSnapshot, snapshot) {
			t.Fatal("migration was not idempotent")
		}
		db.Close()
	}
}

func TestClinicalDirectSaveMigrationFailureRollsBack(t *testing.T) {
	for _, malformed := range []string{
		`UPDATE users SET permissions='invalid-json' WHERE id='sign'`,
		`UPDATE command_permissions SET requirements='invalid-json' WHERE command_key='mixed'`,
	} {
		t.Run(malformed, func(t *testing.T) {
			testClinicalDirectSaveRollback(t, malformed)
		})
	}
}

func testClinicalDirectSaveRollback(t *testing.T, malformed string) {
	path, db := clinicalLegacyFixture(t)
	if _, err := db.Exec(malformed); err != nil {
		t.Fatal(err)
	}
	want := directSaveSnapshot(t, db, `SELECT * FROM records ORDER BY id`)
	grants := directSaveSnapshot(t, db, `SELECT id,permissions FROM users ORDER BY id`)
	db.Close()
	if opened, err := openAsPreLedger(context.Background(), path); err == nil {
		opened.Close()
		t.Fatal("migration accepted malformed permissions")
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if got := directSaveSnapshot(t, db, `SELECT * FROM records ORDER BY id`); got != want {
		t.Fatal("failed migration modified records")
	}
	if got := directSaveSnapshot(t, db, `SELECT id,permissions FROM users ORDER BY id`); got != grants {
		t.Fatal("failed migration modified grants")
	}
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM data_migrations WHERE key='clinical-direct-save-v1'`).Scan(&count); err != nil || count != 0 {
		t.Fatal("failed migration wrote marker", err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&count); err != nil || count != 5 {
		t.Fatal("failed migration revoked sessions", err)
	}
}

func TestFreshClinicalRecordsDefaultToSaved(t *testing.T) {
	db, err := Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now'); INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('r','p','note','{}','staff','now')`); err != nil {
		t.Fatal(err)
	}
	var status string
	if err := db.QueryRow(`SELECT status FROM records WHERE id='r'`).Scan(&status); err != nil || status != "saved" {
		t.Fatalf("new record status = %q: %v", status, err)
	}
}
