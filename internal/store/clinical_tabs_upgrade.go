package store

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/misktech/praxisrx/internal/core"
)

// The examination tab layout became its own administration application. Copy
// the medical examination authority once, so whoever could configure the
// examination keeps configuring its screen, while later edits stay independent.
func applyClinicalTabsAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "clinical-tabs-application-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'clinical-tabs',level FROM access_role_grants WHERE application_id='examination'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'clinical-tabs',level FROM account_application_overrides WHERE application_id='examination'`,
		`INSERT OR IGNORE INTO application_access(application_id,closed,version,updated_by,updated_at) SELECT 'clinical-tabs',closed,version,updated_by,updated_at FROM application_access WHERE application_id='examination'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT id,permissions FROM users WHERE portal='staff'`)
	if err != nil {
		return err
	}
	type account struct{ id, raw string }
	accounts := []account{}
	for rows.Next() {
		var a account
		if err := rows.Scan(&a.id, &a.raw); err != nil {
			rows.Close()
			return err
		}
		accounts = append(accounts, a)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, a := range accounts {
		var grants []string
		if err := json.Unmarshal([]byte(a.raw), &grants); err != nil {
			return err
		}
		oldOpen, newOpen := false, false
		for _, grant := range grants {
			oldOpen = oldOpen || grant == "applications.examination.open"
			newOpen = newOpen || grant == "*" || grant == "applications.clinical-tabs.open"
		}
		if !oldOpen || newOpen {
			continue
		}
		grants = append(grants, "applications.clinical-tabs.open")
		if _, err := tx.ExecContext(ctx, `UPDATE users SET permissions=? WHERE id=?`, core.JSON(grants), a.id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, a.id); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
