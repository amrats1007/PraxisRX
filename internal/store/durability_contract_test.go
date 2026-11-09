package store

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"
)

func TestNewerSchemaIsRejectedBeforeChangingJournalOrDatabaseBytes(t *testing.T) {
	path := filepath.Join(t.TempDir(), "future.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`CREATE TABLE schema_version(version INTEGER PRIMARY KEY,applied_at TEXT); INSERT INTO schema_version VALUES(999,'future'); PRAGMA journal_mode=DELETE;`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if opened, err := Open(t.Context(), path); err == nil {
		opened.Close()
		t.Fatal("opened newer schema")
	}
	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != string(before) {
		t.Error("rejected newer database was modified")
	}
}

func TestDurabilityPragmasApplyToEveryPoolConnection(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	held := []*sql.Conn{}
	defer func() {
		for _, c := range held {
			c.Close()
		}
	}()
	for i := 0; i < 8; i++ {
		c, err := db.Conn(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		held = append(held, c)
		for pragma, want := range map[string]int{"foreign_keys": 1, "synchronous": 2, "busy_timeout": 5000, "wal_autocheckpoint": 1000} {
			var got int
			if err := c.QueryRowContext(t.Context(), "PRAGMA "+pragma).Scan(&got); err != nil || got != want {
				t.Fatalf("connection %d %s=%d expected=%d err=%v", i, pragma, got, want, err)
			}
		}
		var mode string
		if err := c.QueryRowContext(t.Context(), "PRAGMA journal_mode").Scan(&mode); err != nil || mode != "wal" {
			t.Fatalf("mode %q: %v", mode, err)
		}
	}
}

func TestPatientSearchTrigramTriggersTrackLegacyWriters(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('indexed','احمد','now'); INSERT INTO patient_search_terms(patient_id,normalized_text) VALUES('indexed','احمد الاسكندرية');`); err != nil {
		t.Fatal(err)
	}
	count := func(term string) int {
		t.Helper()
		var n int
		if err := db.QueryRow(`SELECT count(*) FROM patient_search_fts WHERE patient_search_fts MATCH ?`, term).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if count(`"احم"`) != 1 {
		t.Fatal("missing Arabic trigram")
	}
	if _, err = db.Exec(`UPDATE patient_search_terms SET normalized_text='ابراهيم الجيزة' WHERE patient_id='indexed'`); err != nil {
		t.Fatal(err)
	}
	if count(`"احم"`) != 0 || count(`"برا"`) != 1 {
		t.Fatal("legacy writer left stale terms")
	}
	if _, err = db.Exec(`DELETE FROM patients WHERE id='indexed'`); err != nil {
		t.Fatal(err)
	}
	if count(`"برا"`) != 0 {
		t.Fatal("deleted identity retained in index")
	}
}

func TestDatabaseFilenameCannotBecomeSQLiteURIOptions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic # percent % space.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var seq int
	var name, actual string
	if err = db.QueryRow("PRAGMA database_list").Scan(&seq, &name, &actual); err != nil {
		t.Fatal(err)
	}
	if filepath.Clean(actual) != filepath.Clean(path) {
		t.Fatalf("opened %q instead of %q", actual, path)
	}
}

func TestMalformedJSONWriteCannotCorruptClinicalHistory(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO patients(id,name,contacts,created_at) VALUES('protected','Protected','[]','now')`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`UPDATE patients SET contacts='broken' WHERE id='protected'`); err == nil {
		t.Fatal("malformed JSON accepted")
	}
	var contacts string
	if err = db.QueryRow(`SELECT contacts FROM patients WHERE id='protected'`).Scan(&contacts); err != nil || contacts != "[]" {
		t.Fatal("draft/history changed", contacts, err)
	}
	if _, err = db.Exec(`UPDATE patients SET contacts='[{"name":"Keep","extra":{"source":"legacy"}}]' WHERE id='protected'`); err != nil {
		t.Fatal("valid unknown JSON fields rejected", err)
	}
}
