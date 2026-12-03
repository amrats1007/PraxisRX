package core

import (
	"context"
	"database/sql"
	"errors"
)

// Built-in grant tables stay intact so adopting editable roles never rewrites
// existing access. Custom identities are independent of workspace kinds.
func SystemRoleGrantTables(id string) (string, string) {
	if _, builtin := SystemRoleByID(id); builtin {
		return "system_role_grants", "system_role_scope_grants"
	}
	return "custom_system_role_grants", "custom_system_role_scope_grants"
}

func SystemRoleRemoved(ctx context.Context, q AccessQueryer, id string) (bool, error) {
	var removed bool
	err := q.QueryRowContext(ctx, "SELECT deleted FROM system_role_definitions WHERE id=?", id).Scan(&removed)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return removed, err
}

func readSystemRoleDefinition(ctx context.Context, q AccessQueryer, id string) (SystemRole, error) {
	role, builtin := SystemRoleByID(id)
	if role.BaseRole == "" {
		role.BaseRole = id
	}
	role.Protected = IsProtectedSystemRole(id)
	var base, ar, en string
	var version int64
	var deleted bool
	err := q.QueryRowContext(ctx, "SELECT base_role,name_ar,name_en,version,deleted FROM system_role_definitions WHERE id=?", id).Scan(&base, &ar, &en, &version, &deleted)
	if errors.Is(err, sql.ErrNoRows) && builtin {
		return role, nil
	}
	if errors.Is(err, sql.ErrNoRows) || deleted {
		return role, E("not_found", 404)
	}
	if err != nil {
		return role, err
	}
	if !builtin {
		role, _ = SystemRoleByID(base)
		role.ID, role.BaseRole, role.Version, role.Configured = id, base, version, true
	}
	role.NameAr, role.NameEn = ar, en
	return role, nil
}

func SystemRoleIDs(ctx context.Context, q AccessQueryer) ([]string, error) {
	rows, err := q.QueryContext(ctx, "SELECT id,deleted FROM system_role_definitions ORDER BY rowid")
	if err != nil {
		return nil, err
	}
	removed := map[string]bool{}
	custom := []string{}
	for rows.Next() {
		var id string
		var deleted bool
		if err = rows.Scan(&id, &deleted); err != nil {
			break
		}
		removed[id] = deleted
		if _, builtin := SystemRoleByID(id); !builtin && !deleted {
			custom = append(custom, id)
		}
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for _, role := range SystemRoleCatalog() {
		if !removed[role.ID] {
			ids = append(ids, role.ID)
		}
	}
	return append(ids, custom...), nil
}

// PersistSystemRole is called inside the authorized command transaction after
// checking delegation, versions and linked account locks.
func PersistSystemRole(ctx context.Context, tx *sql.Tx, role SystemRole) (SystemRole, error) {
	if IsFixedSystemRole(role.ID) {
		return role, E("protected_system_role", 403)
	}
	_, builtin := SystemRoleByID(role.ID)
	if builtin {
		if role.Configured {
			res, err := tx.ExecContext(ctx, "UPDATE system_roles SET version=version+1 WHERE id=? AND version=?", role.ID, role.Version)
			if err != nil {
				return role, err
			}
			n, err := res.RowsAffected()
			if err != nil {
				return role, err
			}
			if n != 1 {
				return role, E("conflict", 409)
			}
		} else if _, err := tx.ExecContext(ctx, "INSERT INTO system_roles(id,version) VALUES(?,1)", role.ID); err != nil {
			return role, err
		}
		if !role.Protected {
			if _, err := tx.ExecContext(ctx, `INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name_ar=excluded.name_ar,name_en=excluded.name_en,version=excluded.version`, role.ID, role.BaseRole, role.NameAr, role.NameEn, role.Version+1); err != nil {
				return role, err
			}
		}
	} else if role.Version == 0 {
		if _, err := tx.ExecContext(ctx, "INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES(?,?,?,?,1)", role.ID, role.BaseRole, role.NameAr, role.NameEn); err != nil {
			return role, err
		}
	} else {
		res, err := tx.ExecContext(ctx, "UPDATE system_role_definitions SET name_ar=?,name_en=?,version=version+1 WHERE id=? AND version=? AND deleted=0", role.NameAr, role.NameEn, role.ID, role.Version)
		if err != nil {
			return role, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return role, err
		}
		if n != 1 {
			return role, E("conflict", 409)
		}
	}
	grants, scopes := SystemRoleGrantTables(role.ID)
	if _, err := tx.ExecContext(ctx, "DELETE FROM "+grants+" WHERE role_id=?", role.ID); err != nil {
		return role, err
	}
	for app, level := range role.Levels {
		if _, err := tx.ExecContext(ctx, "INSERT INTO "+grants+"(role_id,application_id,level) VALUES(?,?,?)", role.ID, app, level); err != nil {
			return role, err
		}
	}
	if role.ApplicationScopesConfigured {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+scopes+" WHERE role_id=?", role.ID); err != nil {
			return role, err
		}
		for scope, levels := range role.ApplicationScopes {
			for app, level := range levels {
				if _, err := tx.ExecContext(ctx, "INSERT INTO "+scopes+"(role_id,scope_id,application_id,level) VALUES(?,?,?,?)", role.ID, scope, app, level); err != nil {
					return role, err
				}
			}
		}
	}
	if role.ID == "guardian" {
		if _, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO system_role_customizations(role_id) VALUES(?)", role.ID); err != nil {
			return role, err
		}
	}
	return ReadSystemRole(ctx, tx, role.ID)
}
