package store

import (
	"context"
	"database/sql"
	"strings"
)

const inventoryRetirementMigration = "inventory-feature-retired-v1"
const inventoryApplicationIDs = "'products','stock-receipts','containers','stock-reconciliation','stock-movements','expiry-alerts','report-stock','stock'"

// Preserve clinical labels before removing the retired catalog. This runs in
// Open's transaction, so a failed upgrade leaves the original database intact.
func applyInventoryRetirement(ctx context.Context, tx *sql.Tx) error {
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, inventoryRetirementMigration).Scan(&applied); err != nil || applied {
		return err
	}
	var products, lots bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_products'),EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_lots')`).Scan(&products, &lots); err != nil {
		return err
	}
	if products {
		// Enrich all revisions, including superseded records. Never replace a
		// physician-entered name/unit or change dose, status, version or timestamps.
		if _, err := tx.ExecContext(ctx, `UPDATE records SET body=json_set(body,
'$.vaccineName',COALESCE(NULLIF(json_extract(body,'$.vaccineName'),''),(SELECT name FROM stock_products WHERE id=json_extract(records.body,'$.productId'))),
'$.legacyUnit',COALESCE(NULLIF(json_extract(body,'$.legacyUnit'),''),(SELECT unit FROM stock_products WHERE id=json_extract(records.body,'$.productId'))))
WHERE kind IN ('vaccination','vaccination_history','vaccination_recommendation','vaccination_administration')
AND EXISTS(SELECT 1 FROM stock_products WHERE id=json_extract(records.body,'$.productId'))`); err != nil {
			return err
		}
	}
	if lots {
		if _, err := tx.ExecContext(ctx, `UPDATE records SET body=json_set(body,'$.lotNumber',(SELECT lot_number FROM stock_lots WHERE id=json_extract(records.body,'$.lotId')))
WHERE kind IN ('vaccination','vaccination_history','vaccination_recommendation','vaccination_administration') AND COALESCE(json_extract(body,'$.lotNumber'),'')=''
AND EXISTS(SELECT 1 FROM stock_lots WHERE id=json_extract(records.body,'$.lotId'))`); err != nil {
			return err
		}
	}
	for _, table := range []string{"stock_discrepancies", "stock_movements", "stock_containers", "stock_lots", "stock_products"} {
		if _, err := tx.ExecContext(ctx, `DROP TABLE IF EXISTS `+table); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM settings WHERE key='stock'`); err != nil {
		return err
	}
	// Invalidate affected sessions before removing their obsolete grants.
	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id IN (SELECT u.id FROM users u,json_each(u.permissions) p WHERE p.value LIKE 'stock.%' OR p.value='vaccinations.administer' OR p.value IN ('applications.stock.open','applications.products.open','applications.stock-receipts.open','applications.containers.open','applications.stock-reconciliation.open','applications.stock-movements.open','applications.expiry-alerts.open','applications.report-stock.open'));
UPDATE users SET permissions=(SELECT json_group_array(value) FROM json_each(users.permissions) WHERE value NOT LIKE 'stock.%' AND value<>'vaccinations.administer' AND value NOT IN ('applications.stock.open','applications.products.open','applications.stock-receipts.open','applications.containers.open','applications.stock-reconciliation.open','applications.stock-movements.open','applications.expiry-alerts.open','applications.report-stock.open'))
WHERE EXISTS(SELECT 1 FROM json_each(users.permissions) WHERE value LIKE 'stock.%' OR value='vaccinations.administer' OR value IN ('applications.stock.open','applications.products.open','applications.stock-receipts.open','applications.containers.open','applications.stock-reconciliation.open','applications.stock-movements.open','applications.expiry-alerts.open','applications.report-stock.open'))`); err != nil {
		return err
	}
	for _, table := range []string{"application_access", "access_role_grants", "account_application_overrides", "system_role_grants", "system_role_scope_grants", "custom_system_role_grants", "custom_system_role_scope_grants", "data_locks"} {
		if _, err := tx.ExecContext(ctx, `DELETE FROM `+table+` WHERE application_id IN (`+inventoryApplicationIDs+`)`); err != nil {
			return err
		}
	}
	// Historical command receipts and audit entries remain immutable. Remove
	// retired authority from derived replay metadata for surviving operations.
	if err := retireTaskCommandMetadata(ctx, tx, "command_permissions", "requirements", withoutInventoryPermissions); err != nil {
		return err
	}
	if err := retireTaskCommandMetadata(ctx, tx, "command_applications", "applications", func(raw string) (string, bool, error) {
		return filterTaskMetadata(raw, func(application string) (string, bool) { return application, !retiredInventoryApplication(application) })
	}); err != nil {
		return err
	}
	for _, statement := range []string{
		`UPDATE command_access SET levels=(SELECT json_group_object(key,value) FROM json_each(command_access.levels) WHERE key NOT IN (` + inventoryApplicationIDs + `))
WHERE EXISTS(SELECT 1 FROM json_each(command_access.levels) WHERE key IN (` + inventoryApplicationIDs + `))`,
		`UPDATE command_access SET resources=(SELECT json_group_array(json(value)) FROM json_each(command_access.resources) WHERE COALESCE(json_extract(value,'$.applicationId'),'') NOT IN (` + inventoryApplicationIDs + `))
WHERE EXISTS(SELECT 1 FROM json_each(command_access.resources) WHERE json_extract(value,'$.applicationId') IN (` + inventoryApplicationIDs + `))`,
		`UPDATE settings SET value=json_set(value,'$.rules',json((SELECT json_group_array(json(value)) FROM json_each(settings.value,'$.rules')
WHERE NOT (COALESCE(json_extract(value,'$.scope'),'')='category' AND COALESCE(json_extract(value,'$.target'),'') IN ('stock','inventory')
OR COALESCE(json_extract(value,'$.scope'),'')='event' AND (COALESCE(json_extract(value,'$.target'),'') LIKE 'stock.%' OR COALESCE(json_extract(value,'$.target'),'')='vaccine.administer')))))
WHERE key='notifications' AND EXISTS(SELECT 1 FROM json_each(settings.value,'$.rules')
WHERE json_extract(value,'$.scope')='category' AND json_extract(value,'$.target') IN ('stock','inventory')
OR json_extract(value,'$.scope')='event' AND (json_extract(value,'$.target') LIKE 'stock.%' OR json_extract(value,'$.target')='vaccine.administer'))`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, inventoryRetirementMigration)
	return err
}

func retiredInventoryApplication(id string) bool {
	switch id {
	case "stock", "products", "stock-receipts", "containers", "stock-reconciliation", "stock-movements", "expiry-alerts", "report-stock":
		return true
	}
	return false
}

func withoutInventoryPermissions(raw string) (string, bool, error) {
	return filterTaskMetadata(raw, func(clause string) (string, bool) {
		permissions := []string{}
		for _, permission := range strings.Split(clause, "|") {
			application := strings.TrimSuffix(strings.TrimPrefix(permission, "applications."), ".open")
			if !strings.HasPrefix(permission, "stock.") && permission != "vaccinations.administer" && !retiredInventoryApplication(application) {
				permissions = append(permissions, permission)
			}
		}
		return strings.Join(permissions, "|"), len(permissions) > 0
	})
}
