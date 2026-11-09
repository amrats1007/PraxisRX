package store

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

// Use a URI so literal ?/# in a local filename can never become driver options.
func databaseURI(path string, values url.Values) string {
	normalized := filepath.ToSlash(path)
	if !strings.HasPrefix(normalized, "/") {
		normalized = "/" + normalized
	}
	u := url.URL{Scheme: "file", Path: normalized, RawQuery: values.Encode()}
	return u.String()
}

// Reject a future/malformed schema before a read-write connection, WAL-mode
// change, migration backup or migration transaction can touch the database.
func checkSchemaCompatibility(ctx context.Context, path string) error {
	info, err := os.Stat(path)
	if os.IsNotExist(err) || (err == nil && info.Size() == 0) {
		return nil
	}
	if err != nil {
		return err
	}
	db, err := sql.Open("sqlite", databaseURI(path, url.Values{"mode": {"ro"}, "_pragma": {"query_only(1)", "busy_timeout(5000)"}}))
	if err != nil {
		return err
	}
	defer db.Close()
	var exists int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_version'`).Scan(&exists); err != nil {
		return err
	}
	if exists == 0 {
		return nil
	} // Supported pre-version legacy schema.
	var version sql.NullInt64
	if err := db.QueryRowContext(ctx, "SELECT MAX(version) FROM schema_version").Scan(&version); err != nil {
		return fmt.Errorf("cannot verify database schema: %w", err)
	}
	if version.Valid && version.Int64 > SchemaVersion {
		return fmt.Errorf("database schema is newer than executable")
	}
	if version.Valid && version.Int64 < 1 {
		return fmt.Errorf("invalid database schema version")
	}
	return nil
}
