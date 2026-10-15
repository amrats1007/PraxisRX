package store

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
)

func TestPatientNumbersBackfillWithoutChangingIdentityAndRemainStable(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec(Schema + `INSERT INTO patients(id,name,created_at) VALUES('b','Second','2026-01-02'),('a','First','2026-01-01');
 CREATE TABLE patient_search_terms(patient_id TEXT PRIMARY KEY REFERENCES patients(id) ON DELETE CASCADE,normalized_text TEXT NOT NULL);
 INSERT INTO patient_search_terms VALUES('a','old cached terms'),('b','old cached terms');`); err != nil {
		t.Fatal(err)
	}
	legacy.Close()
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var first, second int64
	if err = db.QueryRow(`SELECT number FROM patient_numbers WHERE patient_id='a'`).Scan(&first); err != nil {
		t.Fatal("numeric identifier missing:", err)
	}
	if err = db.QueryRow(`SELECT number FROM patient_numbers WHERE patient_id='b'`).Scan(&second); err != nil {
		t.Fatal(err)
	}
	if first <= 0 || second <= first {
		t.Fatalf("not sequential: %d %d", first, second)
	}
	var terms string
	if err = db.QueryRow(`SELECT normalized_text FROM patient_search_terms WHERE patient_id='a'`).Scan(&terms); err != nil || terms != fmt.Sprintf("a first %d", first) {
		t.Fatal("existing search cache did not acquire numeric reference", terms, err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var same int64
	if err = db.QueryRow(`SELECT number FROM patient_numbers WHERE patient_id='a'`).Scan(&same); err != nil || same != first {
		t.Fatal("identifier changed after reopen", same, err)
	}
	if _, err = db.Exec(`DELETE FROM patients WHERE id='b'; INSERT INTO patients(id,name,created_at) VALUES('c','Third','2026-01-03')`); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(`SELECT number FROM patient_numbers WHERE patient_id='c'`).Scan(&same); err != nil || same <= second {
		t.Fatal("deleted identifier reused", same, err)
	}
	var count int
	if err = db.QueryRow(`SELECT COUNT(*) FROM patients WHERE id IN ('a','c')`).Scan(&count); err != nil || count != 2 {
		t.Fatal("internal patient IDs changed", count, err)
	}
}

func TestPatientNumbersAssignUniqueNumbersForConcurrentInserts(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	const total = 16
	var work sync.WaitGroup
	errors := make(chan error, total)
	for i := 0; i < total; i++ {
		work.Add(1)
		go func(index int) {
			defer work.Done()
			_, err := db.Exec(`INSERT INTO patients(id,name,created_at) VALUES(?,?,'2026-01-01')`, fmt.Sprint(index), fmt.Sprint(index))
			errors <- err
		}(i)
	}
	work.Wait()
	close(errors)
	for err := range errors {
		if err != nil {
			t.Fatal(err)
		}
	}
	var count, unique int
	if err = db.QueryRow(`SELECT COUNT(*),COUNT(DISTINCT number) FROM patient_numbers`).Scan(&count, &unique); err != nil || count != total || unique != total {
		t.Fatal(count, unique, err)
	}
}
