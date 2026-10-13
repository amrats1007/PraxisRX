package identity

import (
	"database/sql"
	"errors"
	_ "modernc.org/sqlite"
	"testing"
)

func TestCanonicalPatientResolvesChainsAndRejectsCycles(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`CREATE TABLE patients(id TEXT PRIMARY KEY,canonical_id TEXT); INSERT INTO patients VALUES('root',NULL),('source','middle'),('middle','root'),('cycle-a','cycle-b'),('cycle-b','cycle-a'),('dangling','absent')`); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"root", "middle", "source"} {
		got, err := CanonicalPatient(t.Context(), db, id)
		if err != nil || got != "root" {
			t.Fatalf("%s: %q %v", id, got, err)
		}
	}
	if _, err = CanonicalPatient(t.Context(), db, "missing"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("missing: %v", err)
	}
	for _, id := range []string{"cycle-a", "dangling"} {
		if _, err = CanonicalPatient(t.Context(), db, id); !errors.Is(err, ErrIdentityCycle) {
			t.Fatalf("%s: %v", id, err)
		}
	}
}
