package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// SchemaVersion is the newest schema this executable writes. It equals the
// last entry of migrations; raise it only by appending a migration.
const SchemaVersion = 5

// MinimumSchemaVersion is the oldest recorded schema this executable migrates.
// Version 1 marks every database written before the migration ledger,
// whichever legacy upgrades its executable knew; migration 2 converges them.
const MinimumSchemaVersion = 1

// ErrSchemaNewer reports a database written by a newer executable. Opening it
// would let this executable write a schema it does not understand.
var ErrSchemaNewer = errors.New("database schema is newer than executable")

// A migration is one numbered, append-only schema step. Each runs in its own
// transaction together with the row recording its version, so a failure
// leaves the database at the previous version and the next open resumes it.
//
// Rules: never edit or reorder a released migration; append a new one and
// raise SchemaVersion. Work that must hold on every open (derived indexes)
// belongs in ensureInvariants, not here.
type migration struct {
	version int
	name    string
	// prepare runs before the migration transaction, outside it (e.g. a
	// VACUUM INTO safety copy, which cannot run inside a transaction).
	prepare func(ctx context.Context, db *sql.DB, databasePath string) error
	up      func(ctx context.Context, tx *sql.Tx) error
}

var migrations = []migration{
	{version: 2, name: "legacy-baseline", prepare: backupBeforeMeasurementCatalog, up: applyLegacyBaseline},
	{version: 3, name: "message-test-files", up: applyMessageTestFiles},
	{version: 4, name: "notification-curation", up: applyNotificationCuration},
	{version: 5, name: "portal-messages-application", up: applyPortalMessagesAccessUpgrade},
}

func validateMigrations(list []migration) error {
	if len(list) == 0 {
		return errors.New("no schema migrations")
	}
	for i, m := range list {
		if m.version <= MinimumSchemaVersion {
			return fmt.Errorf("migration %q version %d is not above the pre-ledger schema", m.name, m.version)
		}
		if i > 0 && m.version != list[i-1].version+1 {
			return fmt.Errorf("migration %q version %d does not follow %d", m.name, m.version, list[i-1].version)
		}
		if m.name == "" || m.up == nil {
			return fmt.Errorf("migration %d is incomplete", m.version)
		}
	}
	return nil
}

const schemaVersionTable = `CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`

// migrate applies every migration above the recorded version, in order.
func migrate(ctx context.Context, db *sql.DB, databasePath string, list []migration) error {
	if err := validateMigrations(list); err != nil {
		return err
	}
	if _, err := db.ExecContext(ctx, schemaVersionTable); err != nil {
		return err
	}
	var recorded sql.NullInt64
	if err := db.QueryRowContext(ctx, "SELECT MAX(version) FROM schema_version").Scan(&recorded); err != nil {
		return fmt.Errorf("cannot read database schema version: %w", err)
	}
	current := int(recorded.Int64) // 0: new or pre-version legacy database
	if current > list[len(list)-1].version {
		return ErrSchemaNewer
	}
	for _, m := range list {
		if m.version <= current {
			continue
		}
		if err := applyMigration(ctx, db, databasePath, m); err != nil {
			return fmt.Errorf("schema migration %d (%s): %w", m.version, m.name, err)
		}
	}
	return nil
}

func applyMigration(ctx context.Context, db *sql.DB, databasePath string, m migration) error {
	if m.prepare != nil {
		if err := m.prepare(ctx, db, databasePath); err != nil {
			return err
		}
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = m.up(ctx, tx); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO schema_version(version,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", m.version); err != nil {
		return err
	}
	return tx.Commit()
}

// ensureInvariants repairs derived structures on every open. Steps here must
// be idempotent, cheap when nothing is missing, and never rewrite source data.
func ensureInvariants(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = applyPatientSearchIndex(ctx, tx); err != nil {
		return err
	}
	return tx.Commit()
}
