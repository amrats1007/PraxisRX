package store

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestMigrationListIsContiguousAndEndsAtSchemaVersion(t *testing.T) {
	if err := validateMigrations(migrations); err != nil {
		t.Fatal(err)
	}
	if migrations[0].version != MinimumSchemaVersion+1 {
		t.Fatalf("first migration %d must follow the oldest supported schema %d", migrations[0].version, MinimumSchemaVersion)
	}
	if last := migrations[len(migrations)-1].version; last != SchemaVersion {
		t.Fatalf("last migration %d differs from SchemaVersion %d", last, SchemaVersion)
	}
	if SchemaVersion < 2 {
		t.Fatal("the migration ledger starts at schema 2")
	}
}

func TestValidateMigrationsRejectsGapsDuplicatesAndMissingSteps(t *testing.T) {
	up := func(context.Context, *sql.Tx) error { return nil }
	for name, list := range map[string][]migration{
		"empty":     nil,
		"gap":       {{version: 2, name: "a", up: up}, {version: 4, name: "b", up: up}},
		"duplicate": {{version: 2, name: "a", up: up}, {version: 2, name: "b", up: up}},
		"unordered": {{version: 3, name: "a", up: up}, {version: 2, name: "b", up: up}},
		"unnamed":   {{version: 2, up: up}},
		"no-step":   {{version: 2, name: "a"}},
		"too-low":   {{version: 1, name: "a", up: up}},
	} {
		if validateMigrations(list) == nil {
			t.Errorf("%s: accepted invalid migration list", name)
		}
	}
}

func recordedVersions(t *testing.T, db *sql.DB) []int {
	t.Helper()
	rows, err := db.Query("SELECT version FROM schema_version ORDER BY version")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var versions []int
	for rows.Next() {
		var v int
		if err = rows.Scan(&v); err != nil {
			t.Fatal(err)
		}
		versions = append(versions, v)
	}
	return versions
}

func TestFreshDatabaseRecordsEveryMigration(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	versions := recordedVersions(t, db)
	if len(versions) == 0 || versions[len(versions)-1] != SchemaVersion {
		t.Fatalf("fresh database versions %v, want ending at %d", versions, SchemaVersion)
	}
}

// Every database written before the ledger records schema 1, whichever legacy
// upgrades its executable knew. Migration 2 must converge it exactly once.
func TestPreLedgerDatabaseConvergesOnceAndIsNotReprocessed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	// Simulate an executable from before the ledger: version 1 only, and a
	// legacy step it never ran (the JSON write guard on records).
	if _, err = db.Exec(`DELETE FROM schema_version WHERE version>1; DROP TRIGGER valid_json_records_body_insert; DELETE FROM data_migrations WHERE key='json-write-guards-v1'`); err != nil {
		t.Fatal(err)
	}
	db.Close()

	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	var guards int
	if err = db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='trigger' AND name='valid_json_records_body_insert'`).Scan(&guards); err != nil || guards != 1 {
		t.Fatalf("pre-ledger database did not converge: guards=%d err=%v", guards, err)
	}
	if v := recordedVersions(t, db); v[len(v)-1] != SchemaVersion {
		t.Fatalf("converged database versions %v", v)
	}
	// Once recorded, the frozen legacy chain must not run again on open.
	if _, err = db.Exec(`DROP TRIGGER valid_json_records_body_insert`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='trigger' AND name='valid_json_records_body_insert'`).Scan(&guards); err != nil || guards != 0 {
		t.Fatalf("recorded migration ran again on open: guards=%d err=%v", guards, err)
	}
}

// The derived search index is an invariant, not a migration: it is rebuilt
// whenever its table is missing, on every open.
func TestDerivedSearchIndexIsRepairedOnEveryOpen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`DROP TABLE patient_search_fts`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var tables int
	if err = db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type='table' AND name='patient_search_fts'`).Scan(&tables); err != nil || tables != 1 {
		t.Fatalf("derived search index was not repaired: %d %v", tables, err)
	}
}

func TestFailedMigrationKeepsEarlierStepsAndVersion(t *testing.T) {
	path := filepath.Join(t.TempDir(), "steps.db")
	db, err := sql.Open("sqlite", databaseURI(path, nil))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	boom := errors.New("boom")
	list := []migration{
		{version: 2, name: "first", up: func(ctx context.Context, tx *sql.Tx) error {
			_, err := tx.ExecContext(ctx, "CREATE TABLE first_step(x)")
			return err
		}},
		{version: 3, name: "second", up: func(ctx context.Context, tx *sql.Tx) error {
			if _, err := tx.ExecContext(ctx, "CREATE TABLE second_step(x)"); err != nil {
				return err
			}
			return boom
		}},
	}
	if err = migrate(t.Context(), db, path, list); !errors.Is(err, boom) {
		t.Fatalf("migration error %v, want %v", err, boom)
	}
	if v := recordedVersions(t, db); len(v) != 1 || v[0] != 2 {
		t.Fatalf("versions after failure %v, want [2]", v)
	}
	var first, second int
	db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name='first_step'`).Scan(&first)
	db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name='second_step'`).Scan(&second)
	if first != 1 || second != 0 {
		t.Fatalf("partial migration persisted: first=%d second=%d", first, second)
	}
	// A retry resumes from the failed step only.
	list[1].up = func(ctx context.Context, tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, "CREATE TABLE second_step(x)")
		return err
	}
	if err = migrate(t.Context(), db, path, list); err != nil {
		t.Fatal(err)
	}
	if v := recordedVersions(t, db); len(v) != 2 || v[1] != 3 {
		t.Fatalf("versions after retry %v", v)
	}
}

func TestMigrateRefusesDatabaseNewerThanList(t *testing.T) {
	path := filepath.Join(t.TempDir(), "future.db")
	db, err := sql.Open("sqlite", databaseURI(path, nil))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`CREATE TABLE schema_version(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL); INSERT INTO schema_version VALUES(4,'future')`); err != nil {
		t.Fatal(err)
	}
	list := []migration{{version: 2, name: "a", up: func(context.Context, *sql.Tx) error { return nil }}}
	if err = migrate(t.Context(), db, path, list); !errors.Is(err, ErrSchemaNewer) {
		t.Fatalf("newer database: %v", err)
	}
}

// openAsPreLedger opens path as if an executable from before the migration
// ledger had last written it: such databases record only schema 1, so the
// frozen legacy baseline (migration 2) runs again. Legacy upgrade tests use it
// to prove each legacy step converges and stays idempotent across reopens.
func openAsPreLedger(ctx context.Context, path string) (*sql.DB, error) {
	if info, err := os.Stat(path); err == nil && info.Size() > 0 {
		db, err := sql.Open("sqlite", databaseURI(path, nil))
		if err != nil {
			return nil, err
		}
		var tables int
		err = db.QueryRowContext(ctx, `SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_version'`).Scan(&tables)
		if err == nil && tables == 1 {
			_, err = db.ExecContext(ctx, `DELETE FROM schema_version WHERE version>1`)
		}
		if closeErr := db.Close(); err == nil {
			err = closeErr
		}
		if err != nil {
			return nil, err
		}
	}
	return Open(ctx, path)
}
