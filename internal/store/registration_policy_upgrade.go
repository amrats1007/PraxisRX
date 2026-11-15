package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

// This split shares Open's transaction: values, authority and closure either
// move together once or all remain unchanged. Later grants/revocations diverge.
func applyRegistrationPolicySplit(ctx context.Context, tx *sql.Tx) error {
	const marker = "registration-policy-split-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	var raw, updated string
	err := tx.QueryRowContext(ctx, `SELECT value,updated_at FROM settings WHERE key='registrationSources'`).Scan(&raw, &updated)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil {
		var source map[string]json.RawMessage
		if err = json.Unmarshal([]byte(raw), &source); err != nil {
			return err
		}
		if policyRaw, ok := source["policy"]; ok {
			policy := config.DefaultRegistrationPolicy()
			if string(policyRaw) != "null" {
				policy, err = config.ParseRegistrationPolicy(policyRaw)
				if err != nil {
					return err
				}
			}
			if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO settings(key,value,version,updated_at) VALUES('registrationPolicy',?,1,?)`, core.JSON(policy), updated); err != nil {
				return err
			}
			delete(source, "policy")
			if _, err = tx.ExecContext(ctx, `UPDATE settings SET value=?,version=version+1 WHERE key='registrationSources'`, core.JSON(source)); err != nil {
				return err
			}
		}
	}
	for _, statement := range []string{
		`UPDATE system_roles SET version=version+1 WHERE id IN (SELECT old.role_id FROM system_role_grants old WHERE old.application_id='registration-sources' AND NOT EXISTS(SELECT 1 FROM system_role_grants n WHERE n.role_id=old.role_id AND n.application_id='registration-policy'))`,
		`UPDATE system_role_definitions SET version=version+1 WHERE id IN (SELECT old.role_id FROM custom_system_role_grants old WHERE old.application_id='registration-sources' AND NOT EXISTS(SELECT 1 FROM custom_system_role_grants n WHERE n.role_id=old.role_id AND n.application_id='registration-policy'))`,
		`INSERT OR IGNORE INTO system_role_grants(role_id,application_id,level) SELECT role_id,'registration-policy',level FROM system_role_grants WHERE application_id='registration-sources'`,
		`INSERT OR IGNORE INTO custom_system_role_grants(role_id,application_id,level) SELECT role_id,'registration-policy',level FROM custom_system_role_grants WHERE application_id='registration-sources'`,
		`UPDATE access_roles SET version=version+1 WHERE id IN (SELECT old.role_id FROM access_role_grants old WHERE old.application_id='registration-sources' AND NOT EXISTS(SELECT 1 FROM access_role_grants n WHERE n.role_id=old.role_id AND n.application_id='registration-policy'))`,
		`UPDATE account_application_access SET version=version+1 WHERE user_id IN (SELECT old.user_id FROM account_application_overrides old WHERE old.application_id='registration-sources' AND NOT EXISTS(SELECT 1 FROM account_application_overrides n WHERE n.user_id=old.user_id AND n.application_id='registration-policy'))`,
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'registration-policy',level FROM access_role_grants WHERE application_id='registration-sources'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'registration-policy',level FROM account_application_overrides WHERE application_id='registration-sources'`,
		`INSERT OR IGNORE INTO application_access(application_id,closed,version,updated_by,updated_at) SELECT 'registration-policy',closed,version,updated_by,updated_at FROM application_access WHERE application_id='registration-sources'`,
		`INSERT OR IGNORE INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) SELECT 'registration-policy','setting','registrationPolicy','',closed,version,closed_by,closed_at FROM data_locks WHERE application_id='registration-sources' AND resource_id='registrationSources' AND ((resource_type='setting' AND item_key='') OR (resource_type='setting-item' AND item_key='policy')) ORDER BY closed DESC,version DESC LIMIT 1`,
		`INSERT OR IGNORE INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) SELECT 'registration-policy','setting-item','registrationPolicy',substr(item_key,8),closed,version,closed_by,closed_at FROM data_locks WHERE application_id='registration-sources' AND resource_type='setting-item' AND resource_id='registrationSources' AND item_key LIKE 'policy/%'`,
		`DELETE FROM data_locks WHERE application_id='registration-sources' AND resource_id='registrationSources' AND resource_type='setting-item' AND (item_key='policy' OR item_key LIKE 'policy/%')`,
	} {
		if _, err = tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT id,permissions FROM users WHERE portal='staff'`)
	if err != nil {
		return err
	}
	type account struct{ id, raw string }
	var accounts []account
	for rows.Next() {
		var a account
		if err = rows.Scan(&a.id, &a.raw); err != nil {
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
		if err = json.Unmarshal([]byte(a.raw), &grants); err != nil {
			return err
		}
		oldOpen, newOpen := false, false
		for _, grant := range grants {
			oldOpen = oldOpen || grant == "applications.registration-sources.open"
			newOpen = newOpen || grant == "*" || grant == "applications.registration-policy.open"
		}
		if oldOpen && !newOpen {
			grants = append(grants, "applications.registration-policy.open")
			if _, err = tx.ExecContext(ctx, `UPDATE users SET permissions=? WHERE id=?`, core.JSON(grants), a.id); err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, a.id); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
