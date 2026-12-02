package store

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
)

// clinicianRoleTables lists the role tables whose CHECK constraints predate the
// combined workflow's clinician role, with their current definition.
var clinicianRoleTables = []struct{ name, definition string }{
	{"staff_workspace_roles", `CREATE TABLE staff_workspace_roles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, workspace_role TEXT NOT NULL CHECK(workspace_role IN ('doctor','assistant','clinician','admin')))`},
	{"system_roles", `CREATE TABLE system_roles(id TEXT PRIMARY KEY CHECK(id IN ('doctor','assistant','clinician','admin','guardian')),version INTEGER NOT NULL CHECK(version>0))`},
	{"system_role_definitions", `CREATE TABLE system_role_definitions(id TEXT PRIMARY KEY,base_role TEXT NOT NULL CHECK(base_role IN ('doctor','assistant','clinician')),name_ar TEXT NOT NULL,name_en TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)))`},
}

// applyClinicianRoleConstraints rebuilds older role tables so they accept the
// clinician role. Other tables reference them with ON DELETE CASCADE, so the
// rebuild follows SQLite's documented procedure on one connection with foreign
// keys disabled: dropping the old table must not cascade into saved grants.
func applyClinicianRoleConstraints(ctx context.Context, db *sql.DB) error {
	pending := []int{}
	for i, table := range clinicianRoleTables {
		var definition string
		err := db.QueryRowContext(ctx, `SELECT sql FROM sqlite_master WHERE type='table' AND name=?`, table.name).Scan(&definition)
		if err == sql.ErrNoRows {
			continue // a new database receives the current schema
		}
		if err != nil {
			return err
		}
		if !strings.Contains(definition, "'clinician'") {
			pending = append(pending, i)
		}
	}
	if len(pending) == 0 {
		return nil
	}
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "PRAGMA foreign_keys=OFF"); err != nil {
		return err
	}
	// The pooled connection must not keep foreign keys disabled afterwards.
	defer conn.ExecContext(context.Background(), "PRAGMA foreign_keys=ON")
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, i := range pending {
		table := clinicianRoleTables[i]
		replacement := table.name + "_clinician"
		// Columns added to an older table by ALTER TABLE sit at its end, so
		// copy by name rather than by position.
		columns, err := tableColumns(ctx, tx, table.name)
		if err != nil {
			return err
		}
		list := strings.Join(columns, ",")
		statements := []string{
			strings.Replace(table.definition, "CREATE TABLE "+table.name+"(", "CREATE TABLE "+replacement+"(", 1),
			fmt.Sprintf("INSERT INTO %s(%s) SELECT %s FROM %s", replacement, list, list, table.name),
			"DROP TABLE " + table.name,
			fmt.Sprintf("ALTER TABLE %s RENAME TO %s", replacement, table.name),
		}
		for _, statement := range statements {
			if _, err = tx.ExecContext(ctx, statement); err != nil {
				return fmt.Errorf("rebuild %s: %w", table.name, err)
			}
		}
	}
	rows, err := tx.QueryContext(ctx, "PRAGMA foreign_key_check")
	if err != nil {
		return err
	}
	violation := rows.Next()
	if err = rows.Close(); err != nil {
		return err
	}
	if violation {
		return fmt.Errorf("rebuild role tables: foreign key check failed")
	}
	return tx.Commit()
}

func tableColumns(ctx context.Context, tx *sql.Tx, table string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, "PRAGMA table_info("+table+")")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var cid, notnull, pk int
		var name, kind string
		var defaultValue any
		if err = rows.Scan(&cid, &name, &kind, &notnull, &defaultValue, &pk); err != nil {
			return nil, err
		}
		out = append(out, name)
	}
	return out, rows.Err()
}
