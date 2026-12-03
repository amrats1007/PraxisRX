package auth

import (
	"context"
	"database/sql"
	"errors"

	"github.com/misktech/praxisrx/internal/core"
)

// InitializeSystemRoles adopts shared authority before the application accepts
// requests. Existing role definitions are never reset by a later startup.
func (s *Service) InitializeSystemRoles(ctx context.Context) error {
	tx, err := s.e.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	missing := map[string]bool{}
	for _, spec := range core.SystemRoleCatalog() {
		removed, err := core.SystemRoleRemoved(ctx, tx, spec.ID)
		if err != nil {
			return err
		}
		if removed {
			continue
		}
		role, err := core.ReadSystemRole(ctx, tx, spec.ID)
		if err != nil {
			return err
		}
		if !role.Configured {
			missing[role.ID] = true
		}
	}
	if len(missing) == 0 {
		return tx.Commit()
	}
	ids, err := systemRoleAccountIDs(ctx, tx)
	if err != nil {
		return err
	}
	// Remember who already had administrative authority before defaults replace
	// legacy grants. This is the only pool eligible for continuity recovery.
	administrators := []core.Actor{}
	affected := map[string]bool{}
	for _, id := range ids {
		actor, active, err := accountTarget(tx, id)
		if err != nil {
			return err
		}
		if actor.Portal == "staff" && active && isAccessAdministrator(actor) {
			administrators = append(administrators, actor)
		}
		role, err := core.ResolveSystemRoleID(ctx, tx, id)
		if err != nil {
			return err
		}
		affected[id] = missing[role]
	}
	// Freeze every inferred membership before adding any shared definition;
	// defaults must not change the classification of another legacy account.
	if err := pinSystemRoleMemberships(ctx, tx); err != nil {
		return err
	}
	for _, spec := range core.SystemRoleCatalog() {
		if !missing[spec.ID] {
			continue
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO system_roles(id,version) VALUES(?,1)", spec.ID); err != nil {
			return err
		}
		for app, level := range core.DefaultSystemRoleLevels(spec.ID) {
			if _, err := tx.ExecContext(ctx, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES(?,?,?)", spec.ID, app, level); err != nil {
				return err
			}
		}
		for scope, levels := range core.DefaultSystemRoleScopes(spec.ID) {
			for app, level := range levels {
				if _, err := tx.ExecContext(ctx, "INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES(?,?,?,?)", spec.ID, scope, app, level); err != nil {
					return err
				}
			}
		}
		// Memberships reference a stored definition when a role shares another
		// role's workspace.
		if spec.BaseRole != "" {
			if _, err := tx.ExecContext(ctx, "INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES(?,?,?,?,1) ON CONFLICT(id) DO NOTHING", spec.ID, spec.BaseRole, spec.NameAr, spec.NameEn); err != nil {
				return err
			}
		}
	}
	if len(administrators) > 0 {
		if err := s.retainInitializedAdministrator(ctx, tx, administrators, affected); err != nil {
			return err
		}
	}
	for _, id := range ids {
		if !affected[id] {
			continue
		}
		state, err := core.ReadAccountApplicationAccess(ctx, tx, id)
		if err != nil {
			return err
		}
		if state.Managed {
			_, err = tx.ExecContext(ctx, "UPDATE account_application_access SET version=version+1 WHERE user_id=?", id)
		} else {
			err = core.AdvanceAccountAccessVersion(ctx, tx, id, state.Version)
		}
		if err != nil {
			return err
		}
	}
	return tx.Commit()
}

func systemRoleAccountIDs(ctx context.Context, tx *sql.Tx) ([]string, error) {
	rows, err := tx.QueryContext(ctx, "SELECT id FROM users ORDER BY created_at,id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Service) retainInitializedAdministrator(ctx context.Context, tx *sql.Tx, previous []core.Actor, affected map[string]bool) error {
	if err := s.ensureAdministrator(ctx, tx); err == nil {
		return nil
	} else {
		var reason *core.Error
		if !errors.As(err, &reason) || reason.Code != "last_administrator_required" {
			return err
		}
	}
	role, err := core.ReadSystemRole(ctx, tx, "admin")
	if err != nil {
		return err
	}
	if !isAccessAdministrator(core.Actor{ApplicationLevels: role.Levels}) {
		return core.E("last_administrator_required", 409)
	}
	for _, candidate := range previous {
		// An account that already administered access may keep that authority
		// through the administrator role only within its previous grant ceiling.
		// Full legacy authority includes every real operation, even where an
		// application's cumulative matrix contains a level with no old command
		// (for example creation/deletion in system health).
		fullLegacyAuthority := candidate.ApplicationLevels == nil && dominates(candidate, core.Actor{Permissions: activePermissions()})
		if !fullLegacyAuthority && canDelegate(candidate, role.Levels) != nil {
			continue
		}
		if err := saveWorkspaceRole(tx, candidate.ID, "admin"); err != nil {
			return err
		}
		affected[candidate.ID] = true
		return s.ensureAdministrator(ctx, tx)
	}
	return core.E("last_administrator_required", 409)
}
