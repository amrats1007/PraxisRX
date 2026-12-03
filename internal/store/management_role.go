package store

import (
	"context"
	"database/sql"
	"strings"
)

// applyManagementRoleSchema lets databases created before the built-in
// administration role store it. SQLite cannot widen a CHECK in place, so the
// role tables are rebuilt together while foreign keys stay enabled.
func applyManagementRoleSchema(ctx context.Context, tx *sql.Tx) error {
	var definition string
	if err := tx.QueryRowContext(ctx, `SELECT sql FROM sqlite_schema WHERE name='system_roles'`).Scan(&definition); err != nil {
		return err
	}
	if strings.Contains(definition, "'management'") {
		return nil
	}
	// Parents precede the tables that reference them.
	tables := []struct{ name, columns string }{
		{"system_roles", "id,version"},
		{"system_role_definitions", "id,base_role,name_ar,name_en,version,deleted"},
		{"system_role_customizations", "role_id"},
		{"system_role_grants", "role_id,application_id,level"},
		{"system_role_scope_grants", "role_id,scope_id,application_id,level"},
		{"custom_system_role_grants", "role_id,application_id,level"},
		{"custom_system_role_scope_grants", "role_id,scope_id,application_id,level"},
		{"system_role_memberships", "user_id,role_id"},
	}
	for _, table := range tables {
		if _, err := tx.ExecContext(ctx, "ALTER TABLE "+table.name+" RENAME TO old_"+table.name); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, Schema); err != nil {
		return err
	}
	for _, table := range tables {
		// Definition order is the order in which custom roles are listed.
		if _, err := tx.ExecContext(ctx, "INSERT INTO "+table.name+"("+table.columns+") SELECT "+table.columns+" FROM old_"+table.name+" ORDER BY rowid"); err != nil {
			return err
		}
	}
	for i := len(tables) - 1; i >= 0; i-- {
		if _, err := tx.ExecContext(ctx, "DROP TABLE old_"+tables[i].name); err != nil {
			return err
		}
	}
	return nil
}
