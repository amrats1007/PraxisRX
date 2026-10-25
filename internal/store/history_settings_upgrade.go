package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Copy existing authority once, so future role edits and revocations remain
// independent. This does not change clinical definitions or patient records.
func applyHistorySettingsAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "allergy-conditions-application-split-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'allergy-conditions',level FROM access_role_grants WHERE application_id='medical-history'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'allergy-conditions',level FROM account_application_overrides WHERE application_id='medical-history'`,
		`INSERT OR IGNORE INTO application_access(application_id,closed,version,updated_by,updated_at) SELECT 'allergy-conditions',closed,version,updated_by,updated_at FROM application_access WHERE application_id='medical-history'`,
		`INSERT OR IGNORE INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) SELECT 'allergy-conditions',resource_type,resource_id,item_key,closed,version,closed_by,closed_at FROM data_locks WHERE application_id='medical-history' AND resource_type='setting' AND resource_id='clinicalMasterData'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	var settings string
	err := tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&settings)
	if err != nil && err != sql.ErrNoRows {
		return err
	}
	var masters map[string]any
	json.Unmarshal([]byte(settings), &masters)
	rows, err := tx.QueryContext(ctx, `SELECT item_key FROM data_locks WHERE application_id='medical-history' AND resource_type='setting-item' AND resource_id='clinicalMasterData'`)
	if err != nil {
		return err
	}
	keys := []string{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			rows.Close()
			return err
		}
		keys = append(keys, key)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, key := range keys {
		parts := strings.Split(key, "/")
		if len(parts) < 2 || parts[0] != "medicalHistoryFields" {
			continue
		}
		id, err := url.PathUnescape(parts[1])
		if err != nil {
			continue
		}
		for _, field := range core.MedicalHistoryApplicationFields(masters["medicalHistoryFields"], "allergy-conditions") {
			item, _ := field.(map[string]any)
			if item["id"] != id {
				continue
			}
			if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) SELECT 'allergy-conditions',resource_type,resource_id,item_key,closed,version,closed_by,closed_at FROM data_locks WHERE application_id='medical-history' AND resource_type='setting-item' AND resource_id='clinicalMasterData' AND item_key=?`, key); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM data_locks WHERE application_id='medical-history' AND resource_type='setting-item' AND resource_id='clinicalMasterData' AND item_key=?`, key); err != nil {
				return err
			}
		}
	}
	rows, err = tx.QueryContext(ctx, `SELECT id,permissions FROM users WHERE portal='staff'`)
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
		oldOpen, remove, newOpen := false, false, false
		for _, grant := range grants {
			oldOpen = oldOpen || grant == "applications.medical-history.open"
			remove = remove || grant == "settings.delete"
			newOpen = newOpen || grant == "*" || grant == "applications.allergy-conditions.open"
		}
		if !oldOpen || !remove || newOpen {
			continue
		}
		grants = append(grants, "applications.allergy-conditions.open")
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
