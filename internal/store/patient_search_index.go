package store

import (
	"context"
	"database/sql"
)

const patientSearchIndexMigration = "patient-search-trigram-v1"

// Compact derived index; the normalized text remains the authoritative projection.
// Triggers keep older compatible binaries' SQL writers in sync without requiring
// their application code to know about FTS. No clinical identity is rewritten.
func applyPatientSearchIndex(ctx context.Context, tx *sql.Tx) error {
	var existed, applied int
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM sqlite_master WHERE name='patient_search_fts' AND type='table'`).Scan(&existed); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
CREATE INDEX IF NOT EXISTS patient_directory_recent ON patients(canonical_id,created_at DESC,id DESC) WHERE canonical_id IS NULL;
CREATE VIRTUAL TABLE IF NOT EXISTS patient_search_fts USING fts5(normalized_text,content='patient_search_terms',content_rowid='rowid',tokenize='trigram case_sensitive 1',detail='none');
CREATE TRIGGER IF NOT EXISTS patient_search_fts_insert AFTER INSERT ON patient_search_terms BEGIN
 INSERT INTO patient_search_fts(rowid,normalized_text) VALUES(new.rowid,new.normalized_text);
END;
CREATE TRIGGER IF NOT EXISTS patient_search_fts_delete AFTER DELETE ON patient_search_terms BEGIN
 INSERT INTO patient_search_fts(patient_search_fts,rowid,normalized_text) VALUES('delete',old.rowid,old.normalized_text);
END;
CREATE TRIGGER IF NOT EXISTS patient_search_fts_update AFTER UPDATE OF normalized_text ON patient_search_terms BEGIN
 INSERT INTO patient_search_fts(patient_search_fts,rowid,normalized_text) VALUES('delete',old.rowid,old.normalized_text);
 INSERT INTO patient_search_fts(rowid,normalized_text) VALUES(new.rowid,new.normalized_text);
END;`); err != nil {
		return err
	}
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM data_migrations WHERE key=?`, patientSearchIndexMigration).Scan(&applied); err != nil {
		return err
	}
	if existed == 0 || applied == 0 {
		if _, err := tx.ExecContext(ctx, `INSERT INTO patient_search_fts(patient_search_fts) VALUES('rebuild')`); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, patientSearchIndexMigration)
		return err
	}
	return nil
}
