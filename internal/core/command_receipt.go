package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// CommandReceipt is proof of a recorded effect, never its saved response. An
// unresolved result is not proof that a concurrent command did not/will not save.
// RecordedAt is the command's serialization timestamp, not an exact commit time.
type CommandReceipt struct {
	Status     string `json:"status"`
	Action     string `json:"action,omitempty"`
	Resource   string `json:"resource,omitempty"`
	RecordedAt string `json:"recordedAt,omitempty"`
}

// ReadCommandReceipt rechecks the authenticated request, both actor snapshots,
// original permission/application requirements and current resource locks in
// one serialized transaction. It never reads the cached response or payload.
func (e *Engine) ReadCommandReceipt(ctx context.Context, actor Actor, key string) (*CommandReceipt, error) {
	if strings.TrimSpace(key) == "" || len(key) > 128 {
		return nil, E("idempotency_required", 400)
	}
	if actor.ID == "" {
		return nil, E("unauthorized", 401)
	}
	if actor.Portal != "staff" || actor.Restricted {
		return nil, E("forbidden", 403)
	}
	result := &CommandReceipt{Status: "unresolved"}
	err := e.authorizeRead(ctx, actor, nil, nil, func(tx *sql.Tx) error {
		var action, resource, recordedAt string
		var permissionsJSON, applicationsJSON, levelsJSON, resourcesJSON sql.NullString
		err := tx.QueryRowContext(ctx, `SELECT c.action,c.resource,c.created_at,p.requirements,a.applications,x.levels,x.resources
FROM commands c
LEFT JOIN command_permissions p ON p.actor_id=c.actor_id AND p.command_key=c.command_key
LEFT JOIN command_applications a ON a.actor_id=c.actor_id AND a.command_key=c.command_key
LEFT JOIN command_access x ON x.actor_id=c.actor_id AND x.command_key=c.command_key
WHERE c.actor_id=? AND c.command_key=?`, actor.ID, key).Scan(&action, &resource, &recordedAt, &permissionsJSON, &applicationsJSON, &levelsJSON, &resourcesJSON)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		// A legacy receipt cannot reconstruct original authority without the
		// original request payload. Refuse disclosure instead of guessing.
		for _, raw := range []sql.NullString{permissionsJSON, applicationsJSON, levelsJSON, resourcesJSON} {
			if !raw.Valid || len(raw.String) > 1<<20 {
				return E("forbidden", 403)
			}
		}
		if action == "" || len(action) > 128 || len(resource) > 4096 {
			return E("forbidden", 403)
		}
		if _, err := time.Parse(time.RFC3339Nano, recordedAt); err != nil {
			return E("forbidden", 403)
		}
		if strings.HasPrefix(action, "task.") || RetiredBusinessCommand(action) {
			return E("not_found", 404)
		}
		if action == "record.restrict" || action == "test.restrict" {
			return E("clinical_visibility_retired", 410)
		}
		var required PermissionRequirements
		var applications []string
		var levels map[string]int
		var resources []DataResource
		if json.Unmarshal([]byte(permissionsJSON.String), &required) != nil || json.Unmarshal([]byte(applicationsJSON.String), &applications) != nil || json.Unmarshal([]byte(levelsJSON.String), &levels) != nil || json.Unmarshal([]byte(resourcesJSON.String), &resources) != nil || levels == nil || len(required) > 256 || len(applications) > 256 || len(levels) > 256 || len(resources) > 4096 {
			return E("forbidden", 403)
		}
		for id, minimum := range levels {
			if _, known := catalogApplication(id); !known || minimum < 1 || minimum > 5 {
				return E("forbidden", 403)
			}
		}
		current, err := commandActor(ctx, tx, actor)
		if err != nil {
			return err
		}
		if err = RequirePermissions(actor, required); err != nil {
			return err
		}
		if err = RequirePermissions(current, required); err != nil {
			return err
		}
		if err = requireOpenOperationalVisit(ctx, tx, action, resource); err != nil {
			return err
		}
		if err = checkApplicationScopes(ctx, tx, applications); err != nil {
			return err
		}
		if err = requireCommandApplicationLevels(actor, current, levels); err != nil {
			return err
		}
		if err = checkDataResources(ctx, tx, resources); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES(?,?,?,?,?,?)", ID(), actor.ID, "data.read", "command-receipt", Time(e.Now()), RequestID(ctx)); err != nil {
			return err
		}
		result = &CommandReceipt{Status: "committed", Action: action, Resource: resource, RecordedAt: recordedAt}
		return nil
	})
	if err != nil {
		// Shared guards can attach resource details for an editor. This endpoint
		// never exposes those stored identifiers on an authority denial.
		var typed *Error
		if errors.As(err, &typed) {
			return nil, E(typed.Code, typed.Status)
		}
		return nil, err
	}
	return result, nil
}
