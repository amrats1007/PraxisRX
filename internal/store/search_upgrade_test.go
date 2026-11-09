package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestSearchUpgradePreservesLegacyClinicalBytesAndCanRebuildDerivedData(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	body := `{ "note": "keep spacing", "unknown": { "source": "legacy" } }`
	if _, err = legacy.Exec(Schema + receptionSchema + `INSERT INTO schema_version VALUES(1,'old'); INSERT INTO patients(id,name,contacts,created_at) VALUES('legacy','أَحْمَد','legacy malformed contacts','old'); INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('author','staff','author','Author','test','old');`); err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec(`INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('note','legacy','note',?,'author','old')`, body); err != nil {
		t.Fatal(err)
	}
	legacy.Close()
	for pass := 0; pass < 3; pass++ {
		db, err := Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var got, contacts string
		if err = db.QueryRow(`SELECT r.body,p.contacts FROM records r JOIN patients p ON p.id=r.patient_id WHERE r.id='note'`).Scan(&got, &contacts); err != nil || got != body || contacts != "legacy malformed contacts" {
			t.Fatal("upgrade rewrote clinical bytes", got, contacts, err)
		}
		var n int
		if err = db.QueryRow(`SELECT count(*) FROM patient_search_fts WHERE patient_search_fts MATCH '"احم"'`).Scan(&n); err != nil || n != 1 {
			t.Fatal("backfill/rebuild lost Arabic identity", n, err)
		}
		if err = db.QueryRow(`SELECT count(*) FROM data_migrations WHERE key=?`, patientSearchIndexMigration).Scan(&n); err != nil || n != 1 {
			t.Fatal("non-idempotent index migration", n, err)
		}
		if pass == 1 {
			if _, err = db.Exec(`DROP TABLE patient_search_fts`); err != nil {
				t.Fatal(err)
			}
		}
		db.Close()
	}
}
