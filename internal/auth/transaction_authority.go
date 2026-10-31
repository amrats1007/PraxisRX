package auth

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func (s *Service) commandAuthority(ctx context.Context, snapshot core.Actor, sessionHash string, requirePolicies bool) func(*sql.Tx) error {
	return func(tx *sql.Tx) error {
		var portal, raw, expires, workspaceRole string
		var active, restricted int
		err := tx.QueryRowContext(ctx, "SELECT u.portal,u.permissions,u.active,u.must_change,s.expires_at,COALESCE(w.workspace_role,'') FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE s.token_hash=? AND s.user_id=?", sessionHash, snapshot.ID).Scan(&portal, &raw, &active, &restricted, &expires, &workspaceRole)
		if errors.Is(err, sql.ErrNoRows) {
			return core.E("unauthorized", 401)
		}
		if err != nil {
			return err
		}
		if active != 1 || portal != snapshot.Portal {
			return core.E("unauthorized", 401)
		}
		expiry, err := time.Parse(time.RFC3339Nano, expires)
		if err != nil || !expiry.After(s.e.Now()) {
			return core.E("unauthorized", 401)
		}
		if restricted != 0 {
			return core.E("password_change_required", 403)
		}
		var permissions []string
		if err = json.Unmarshal([]byte(raw), &permissions); err != nil {
			return core.E("unauthorized", 401)
		}
		fresh := core.Actor{ID: snapshot.ID, Portal: portal, Permissions: permissions, WorkspaceRole: workspaceRole}
		if err := core.ApplyApplicationAccess(ctx, tx, &fresh); err != nil {
			return err
		}
		if snapshot.ApplicationScope != "" {
			fresh, err = core.ScopeActor(fresh, snapshot.ApplicationScope)
			if err != nil {
				return err
			}
		}
		if core.JSON(fresh.Permissions) != core.JSON(snapshot.Permissions) || core.JSON(fresh.ApplicationLevels) != core.JSON(snapshot.ApplicationLevels) || fresh.WorkspaceRole != snapshot.WorkspaceRole || core.JSON(fresh.ApplicationScopes) != core.JSON(snapshot.ApplicationScopes) || fresh.ApplicationScopesConfigured != snapshot.ApplicationScopesConfigured || core.JSON(fresh.ApplicationBaseLevels) != core.JSON(snapshot.ApplicationBaseLevels) {
			return core.E("permissions_changed", 403)
		}
		if requirePolicies {
			acknowledged, err := guardianPoliciesAcknowledged(ctx, tx, snapshot.ID)
			if err != nil {
				return err
			}
			if !acknowledged {
				return core.E("policy_acknowledgement_required", 403)
			}
		}
		return nil
	}
}
