package store

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"github.com/misktech/praxisrx/internal/localstorage"
	_ "modernc.org/sqlite"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

//go:embed schema.sql
var Schema string

func Open(ctx context.Context, path string) (*sql.DB, error) {
	if err := localstorage.Validate(path); err != nil {
		return nil, err
	}
	var err error
	path, err = filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if err = checkSchemaCompatibility(ctx, path); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", databaseURI(path, url.Values{"_pragma": {"foreign_keys(1)", "busy_timeout(5000)", "synchronous(FULL)", "wal_autocheckpoint(1000)"}}))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(8)
	// Keep the bounded pool warm after bursts; opening SQLite connections also
	// rebuilds their schema/page caches. The default idle limit of two churned
	// hundreds of connections during ten-client clinic traffic.
	db.SetMaxIdleConns(8)
	fail := func(err error) (*sql.DB, error) { db.Close(); return nil, err }
	var version string
	if err = db.QueryRowContext(ctx, "SELECT sqlite_version()").Scan(&version); err != nil {
		return fail(err)
	}
	p := strings.Split(version, ".")
	if len(p) < 3 {
		return fail(fmt.Errorf("unsupported SQLite runtime"))
	}
	major, _ := strconv.Atoi(p[0])
	minor, _ := strconv.Atoi(p[1])
	patch, _ := strconv.Atoi(p[2])
	if major < 3 || (major == 3 && (minor < 51 || (minor == 51 && patch < 3))) {
		return fail(fmt.Errorf("SQLite runtime %s lacks required WAL fix", version))
	}
	if _, err = db.ExecContext(ctx, "PRAGMA journal_mode=WAL"); err != nil {
		return fail(err)
	}
	if err = migrate(ctx, db, path, migrations); err != nil {
		return fail(err)
	}
	if err = ensureInvariants(ctx, db); err != nil {
		return fail(err)
	}
	return db, nil
}
