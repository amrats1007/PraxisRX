package store

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/misktech/praxisrx/internal/core"
)

// Backfill only the opener for the newly introduced settings application.
// A separate durable marker preserves intentional revocations on later opens.
func applyGrowthStandardsAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	return applySettingsApplicationAccessUpgrade(ctx, tx, "growth-standards-open-permission-v1", "applications.growth-standards.open")
}

func applyRegistrationSourcesAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	return applySettingsApplicationAccessUpgrade(ctx, tx, "registration-sources-open-permission-v1", "applications.registration-sources.open")
}

func applySettingsApplicationAccessUpgrade(ctx context.Context, tx *sql.Tx, marker, opener string) error {
	var count int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM data_migrations WHERE key=?", marker).Scan(&count); err != nil {
		return err
	}
	if count != 0 {
		return nil
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,permissions FROM users WHERE portal='staff'")
	if err != nil {
		return err
	}
	type entry struct{ id, raw string }
	entries := []entry{}
	for rows.Next() {
		var value entry
		if err := rows.Scan(&value.id, &value.raw); err != nil {
			rows.Close()
			return err
		}
		entries = append(entries, value)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, value := range entries {
		var permissions []string
		if err := json.Unmarshal([]byte(value.raw), &permissions); err != nil {
			return err
		}
		canDelete, hasOpener := false, false
		for _, grant := range permissions {
			canDelete = canDelete || grant == "settings.delete"
			hasOpener = hasOpener || grant == "*" || grant == opener
		}
		if !canDelete || hasOpener {
			continue
		}
		permissions = append(permissions, opener)
		if _, err := tx.ExecContext(ctx, "UPDATE users SET permissions=? WHERE id=?", core.JSON(permissions), value.id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=?", value.id); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", marker)
	return err
}
