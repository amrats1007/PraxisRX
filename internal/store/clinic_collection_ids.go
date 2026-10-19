package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
)

func applyClinicCollectionIDs(ctx context.Context, tx *sql.Tx) error {
	var applied int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM data_migrations WHERE key='clinic-collection-identities-v1'").Scan(&applied); err != nil {
		return err
	}
	if applied > 0 {
		return nil
	}
	var raw string
	err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='clinic'").Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil {
		normalized, err := config.ClinicCollectionIDs(json.RawMessage(raw))
		if err != nil {
			return err
		}
		if string(normalized) != raw {
			if _, err = tx.ExecContext(ctx, "UPDATE settings SET value=?,version=version+1 WHERE key='clinic'", string(normalized)); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO data_migrations(key,applied_at) VALUES('clinic-collection-identities-v1',strftime('%Y-%m-%dT%H:%M:%fZ','now'))")
	return err
}
