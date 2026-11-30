package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestBookingReportCategoryMigrationPreservesAttachments(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	legacy := strings.Replace(receptionSchema, "category TEXT NOT NULL CHECK(length(trim(category)) BETWEEN 1 AND 200)", "category TEXT NOT NULL CHECK(category IN ('laboratory','imaging','other'))", 1)
	if _, err = old.Exec(Schema + legacy + `
INSERT INTO schema_version VALUES(1,'old');
INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('g','guardian','g','Guardian','hash','old');
INSERT INTO patients(id,name,created_at) VALUES('p','Patient','old');
INSERT INTO booking_requests(id,patient_id,guardian_id,start_at,visit_type,priority,created_at,updated_at) VALUES('request','p','g','2026-12-01T10:00:00Z','consult','normal','old','old');
INSERT INTO booking_request_external_results(id,request_id,position,name,category,created_at) VALUES('result','request',1,'Test','laboratory','old');
INSERT INTO booking_request_files(id,patient_id,guardian_id,request_id,result_id,name,media_type,size,blob_key,created_at) VALUES('file','p','g','request','result','report.pdf','application/pdf',1,'blob','old');`); err != nil {
		old.Close()
		t.Fatal(err)
	}
	old.Close()
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE booking_request_external_results SET category='اختبارات الحساسية' WHERE id='result'`); err != nil {
		t.Fatal(err)
	}
	var linked int
	if err := db.QueryRow(`SELECT COUNT(*) FROM booking_request_files f JOIN booking_request_external_results r ON r.id=f.result_id AND r.request_id=f.request_id WHERE f.id='file'`).Scan(&linked); err != nil || linked != 1 {
		t.Fatalf("report attachment link: %d %v", linked, err)
	}
	if _, err := db.Exec(`UPDATE booking_request_files SET result_id='missing' WHERE id='file'`); err == nil {
		t.Fatal("missing report accepted by the migrated attachment table")
	}
}

func TestReceptionSchemaPreservesExistingSchemaOne(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = old.Exec(Schema); err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{
		`INSERT INTO schema_version VALUES(1,'old')`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('s','staff','s','Staff','unchanged','["visits.manage"]','old'),('g','guardian','g','Guardian','hash','[]','old')`,
		`INSERT INTO patients(id,name,address,contacts,created_at) VALUES('root','أَحْمَد','الإسكندرية','[{"name":"خال","phone":"٠١٢٣٤٥٦٧٨٩٠"}]','old'),('legacy-۱۲','Alias','','[]','old')`,
		`UPDATE patients SET canonical_id='root' WHERE id='legacy-۱۲'`,
		`INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('r','legacy-۱۲','note','{"secret":"unaltered"}','s','old')`,
		`INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('pay','legacy-۱۲','cash',4321,'s','old')`,
		`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('b','g','legacy-۱۲','parent','s','old','evidence')`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v','legacy-۱۲','consult','normal','2026-10-12T22:30:00Z','2026-10-12T22:30:00Z',1,'[]','old')`,
	} {
		if _, err = old.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	old.Close()
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var schema, amount int
	var id, body, patient, terms, day, source, perms string
	if err = db.QueryRow(`SELECT MAX(version) FROM schema_version`).Scan(&schema); err != nil || schema != 1 || SchemaVersion != 1 {
		t.Fatal(schema, err)
	}
	if err = db.QueryRow(`SELECT id FROM patients WHERE id='legacy-۱۲'`).Scan(&id); err != nil || id != "legacy-۱۲" {
		t.Fatal(id, err)
	}
	if err = db.QueryRow(`SELECT body FROM records WHERE id='r'`).Scan(&body); err != nil || body != `{"secret":"unaltered"}` {
		t.Fatal(body, err)
	}
	if err = db.QueryRow(`SELECT amount_minor FROM payments WHERE id='pay'`).Scan(&amount); err != nil || amount != 4321 {
		t.Fatal(amount, err)
	}
	if err = db.QueryRow(`SELECT patient_id FROM bindings WHERE id='b'`).Scan(&patient); err != nil || patient != "legacy-۱۲" {
		t.Fatal(patient, err)
	}
	if err = db.QueryRow(`SELECT permissions FROM users WHERE id='s'`).Scan(&perms); err != nil || perms != `["visits.manage","visits.create","visits.delete","visits.read"]` {
		t.Fatal(perms, err)
	}
	if err = db.QueryRow(`SELECT normalized_text FROM patient_search_terms WHERE patient_id='root'`).Scan(&terms); err != nil {
		t.Fatal("search backfill absent:", err)
	}
	for _, term := range []string{"احمد", "الاسكندرية", "خال", "01234567890", "legacy-12"} {
		if !strings.Contains(terms, term) {
			t.Fatalf("missing backfilled term %q: %q", term, terms)
		}
	}
	if err = db.QueryRow(`SELECT operating_day,source FROM visit_registration WHERE visit_id='v'`).Scan(&day, &source); err != nil || day != "2026-10-13" || source != "walk-in" {
		t.Fatal(day, source, err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO reception_preferences(user_id,body,version) VALUES('s','{}',1)`); err != nil {
		t.Fatal(err)
	}
}
