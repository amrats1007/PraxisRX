package store

import (
	"context"
	"database/sql"
	"encoding/json"
)

const bookingCapacityMergeMigration = "booking-capacity-merged-v1"

// mergedBookingCapacityApplications were separate permission applications for
// daily capacity and guardian portal booking. Both now belong to one
// application, so any stored grant to either becomes a grant to the merged one.
var mergedBookingCapacityApplications = map[string]bool{"daily-capacity": true, "portal-capacity": true}

const bookingCapacityApplication = "booking-capacity"

// A role that could use either half keeps the higher of its two levels, so no
// existing administrator loses access to capacity settings they already managed.
func applyBookingCapacityMerge(ctx context.Context, tx *sql.Tx) error {
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, bookingCapacityMergeMigration).Scan(&applied); err != nil || applied {
		return err
	}
	const old = `('daily-capacity','portal-capacity')`
	for _, statement := range []string{
		// Invalidate cached authority before changing the grants it was built from.
		`UPDATE account_application_access SET version=version+1 WHERE user_id IN (SELECT user_id FROM account_application_overrides WHERE application_id IN ` + old + `) OR role_id IN (SELECT role_id FROM access_role_grants WHERE application_id IN ` + old + `)`,
		`UPDATE access_roles SET version=version+1 WHERE id IN (SELECT role_id FROM access_role_grants WHERE application_id IN ` + old + `)`,
		`UPDATE system_roles SET version=version+1 WHERE id IN (SELECT role_id FROM system_role_grants WHERE application_id IN ` + old + ` UNION SELECT role_id FROM system_role_scope_grants WHERE application_id IN ` + old + ` OR scope_id IN ('administration/daily-capacity','administration/portal-capacity'))`,
		`UPDATE system_role_definitions SET version=version+1 WHERE id IN (SELECT role_id FROM custom_system_role_grants WHERE application_id IN ` + old + ` UNION SELECT role_id FROM custom_system_role_scope_grants WHERE application_id IN ` + old + ` OR scope_id IN ('administration/daily-capacity','administration/portal-capacity'))`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	for _, grants := range []struct{ table, owner string }{
		{"access_role_grants", "role_id"},
		{"account_application_overrides", "user_id"},
		{"system_role_grants", "role_id"},
		{"custom_system_role_grants", "role_id"},
		{"system_role_scope_grants", "role_id,scope_id"},
		{"custom_system_role_scope_grants", "role_id,scope_id"},
	} {
		if err := mergeBookingCapacityGrants(ctx, tx, grants.table, grants.owner, old); err != nil {
			return err
		}
	}
	for _, table := range []string{"system_role_scope_grants", "custom_system_role_scope_grants"} {
		if err := mergeBookingCapacityScopes(ctx, tx, table); err != nil {
			return err
		}
	}
	// Replay and notification metadata must name the application that current
	// authorization computes, or retried commands and unread events stop matching.
	if err := retireTaskCommandMetadata(ctx, tx, "command_applications", "applications", mergeBookingCapacityList); err != nil {
		return err
	}
	if err := retireTaskCommandMetadata(ctx, tx, "command_access", "levels", mergeBookingCapacityLevels); err != nil {
		return err
	}
	if err := mergeBookingCapacityUnread(ctx, tx); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, bookingCapacityMergeMigration)
	return err
}

func mergeBookingCapacityGrants(ctx context.Context, tx *sql.Tx, table, owner, old string) error {
	// An existing merged grant (only possible from a partial manual edit) still
	// takes part in the maximum.
	for _, statement := range []string{
		`INSERT INTO ` + table + `(` + owner + `,application_id,level)
SELECT ` + owner + `,'booking-capacity',MAX(level) FROM ` + table + ` WHERE application_id IN ` + old + ` OR application_id='booking-capacity' GROUP BY ` + owner + `
HAVING SUM(application_id IN ` + old + `)>0
ON CONFLICT DO UPDATE SET level=excluded.level`,
		`DELETE FROM ` + table + ` WHERE application_id IN ` + old,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

func mergeBookingCapacityScopes(ctx context.Context, tx *sql.Tx, table string) error {
	const scopes = `('administration/daily-capacity','administration/portal-capacity')`
	for _, statement := range []string{
		`INSERT INTO ` + table + `(role_id,scope_id,application_id,level)
SELECT role_id,'administration/booking-capacity',application_id,MAX(level) FROM ` + table + ` WHERE scope_id IN ` + scopes + ` OR scope_id='administration/booking-capacity' GROUP BY role_id,application_id
HAVING SUM(scope_id IN ` + scopes + `)>0
ON CONFLICT DO UPDATE SET level=excluded.level`,
		`DELETE FROM ` + table + ` WHERE scope_id IN ` + scopes,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

func mergeBookingCapacityList(raw string) (string, bool, error) {
	var applications []string
	if err := json.Unmarshal([]byte(raw), &applications); err != nil {
		return "", false, err
	}
	merged, changed, seen := make([]string, 0, len(applications)), false, map[string]bool{}
	for _, id := range applications {
		if mergedBookingCapacityApplications[id] {
			id, changed = bookingCapacityApplication, true
		}
		if !seen[id] {
			seen[id] = true
			merged = append(merged, id)
		}
	}
	if !changed {
		return raw, false, nil
	}
	encoded, err := json.Marshal(merged)
	return string(encoded), true, err
}

func mergeBookingCapacityLevels(raw string) (string, bool, error) {
	var levels map[string]int
	if err := json.Unmarshal([]byte(raw), &levels); err != nil {
		return "", false, err
	}
	changed := false
	for id, level := range levels {
		if !mergedBookingCapacityApplications[id] {
			continue
		}
		changed = true
		delete(levels, id)
		if level > levels[bookingCapacityApplication] {
			levels[bookingCapacityApplication] = level
		}
	}
	if !changed {
		return raw, false, nil
	}
	encoded, err := json.Marshal(levels)
	return string(encoded), true, err
}

func mergeBookingCapacityUnread(ctx context.Context, tx *sql.Tx) error {
	var exists bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM pragma_table_info('notification_unread') WHERE name='application_scopes')`).Scan(&exists); err != nil || !exists {
		return err
	}
	rows, err := tx.QueryContext(ctx, `SELECT user_id,event_id,application_scopes FROM notification_unread WHERE application_scopes LIKE '%daily-capacity%' OR application_scopes LIKE '%portal-capacity%'`)
	if err != nil {
		return err
	}
	type update struct{ user, event, value string }
	updates := []update{}
	for rows.Next() {
		var user, event, raw string
		if err := rows.Scan(&user, &event, &raw); err != nil {
			rows.Close()
			return err
		}
		value, changed, err := mergeBookingCapacityList(raw)
		if err != nil {
			rows.Close()
			return err
		}
		if changed {
			updates = append(updates, update{user, event, value})
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, item := range updates {
		if _, err := tx.ExecContext(ctx, `UPDATE notification_unread SET application_scopes=? WHERE user_id=? AND event_id=?`, item.value, item.user, item.event); err != nil {
			return err
		}
	}
	return nil
}
