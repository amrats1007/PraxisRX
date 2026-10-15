package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestRefundScopeMigrationPreservesExistingRequests(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-refunds.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	schema := strings.Replace(Schema, " visit_id TEXT REFERENCES visits(id), request_group_id TEXT,", "", 1)
	if _, err = legacy.Exec(schema + `
INSERT INTO patients(id,name,created_at) VALUES('p','Legacy patient','before');
INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('pay','p','cash',5000,'staff','before');
INSERT INTO refunds(id,payment_id,amount_minor,reason,requested_by,created_at) VALUES('refund','pay',1200,'Original request','staff','before');`); err != nil {
		t.Fatal(err)
	}
	legacy.Close()
	for i := 0; i < 2; i++ {
		db, err := Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var visit, group sql.NullString
		var amount int
		var status string
		if err = db.QueryRow("SELECT visit_id,request_group_id,amount_minor,status FROM refunds WHERE id='refund'").Scan(&visit, &group, &amount, &status); err != nil {
			db.Close()
			t.Fatal(err)
		}
		if visit.Valid || group.Valid || amount != 1200 || status != "requested" {
			db.Close()
			t.Fatalf("legacy refund changed: %v %v %d %s", visit, group, amount, status)
		}
		db.Close()
	}
}
