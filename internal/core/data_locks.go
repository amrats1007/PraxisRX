package core

import (
	"context"
	"database/sql"
	"errors"
)

type DataResource struct {
	ApplicationID string `json:"applicationId"`
	Type          string `json:"resourceType"`
	ID            string `json:"resourceId"`
	Key           string `json:"itemKey,omitempty"`
}

type DataLockState struct {
	DataResource
	Closed   bool   `json:"closed"`
	Version  int64  `json:"version"`
	ClosedBy string `json:"closedBy"`
	ClosedAt string `json:"closedAt"`
	CanClose bool   `json:"canClose"`
	CanOpen  bool   `json:"canOpen"`
}

func readDataLock(ctx context.Context, q AccessQueryer, resource DataResource) (DataLockState, error) {
	state := DataLockState{DataResource: resource}
	if resource.ApplicationID == "roles" && resource.Type == "system-role" && IsProtectedSystemRole(resource.ID) {
		return state, nil
	}
	err := q.QueryRowContext(ctx, `SELECT closed,version,closed_by,closed_at FROM data_locks WHERE application_id=? AND resource_type=? AND resource_id=? AND item_key=?`, resource.ApplicationID, resource.Type, resource.ID, resource.Key).Scan(&state.Closed, &state.Version, &state.ClosedBy, &state.ClosedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return state, nil
	}
	return state, err
}

func ReadDataLock(ctx context.Context, q AccessQueryer, a Actor, resource DataResource) (DataLockState, error) {
	if err := RequireApplicationLevel(a, resource.ApplicationID, 1); err != nil {
		return DataLockState{}, err
	}
	if err := requireDataResourceAuthority(ctx, q, a, resource); err != nil {
		return DataLockState{}, err
	}
	canonical, err := CanonicalDataResource(ctx, q, resource)
	if err != nil {
		return DataLockState{}, err
	}
	state, err := readDataLock(ctx, q, canonical)
	if err != nil {
		return state, err
	}
	// Authorization and response use the requested screen's application; only
	// storage uses the canonical identity shared by every route to this entity.
	state.DataResource = resource
	if resource.ApplicationID == "roles" && resource.Type == "system-role" && IsProtectedSystemRole(resource.ID) {
		return state, nil
	}
	state.CanClose = !state.Closed && RequireApplicationLevel(a, resource.ApplicationID, 3) == nil
	state.CanOpen = state.Closed && RequireApplicationLevel(a, resource.ApplicationID, 4) == nil
	return state, nil
}

func (e *Engine) SetDataLock(ctx context.Context, a Actor, key string, resource DataResource, version int64, closed bool) (DataLockState, error) {
	if resource.ApplicationID == "roles" && resource.Type == "system-role" && IsProtectedSystemRole(resource.ID) {
		return DataLockState{}, E("protected_system_role", 403)
	}
	action := "data.open"
	minimum := 4
	if closed {
		action = "data.close"
		minimum = 3
	}
	if a.Portal != "staff" {
		return DataLockState{}, E("forbidden", 403)
	}
	if err := RequireApplicationLevel(a, resource.ApplicationID, minimum); err != nil {
		return DataLockState{}, err
	}
	ctx = WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		return requireDataResourceAuthority(ctx, tx, a, resource)
	})
	_, err := e.Command(ctx, a, key, action, JSON(resource), map[string]any{"resource": resource, "version": version}, func(tx *sql.Tx) (any, error) {
		canonical, err := CanonicalDataResource(ctx, tx, resource)
		if err != nil {
			return nil, err
		}
		state, err := readDataLock(ctx, tx, canonical)
		if err != nil {
			return nil, err
		}
		if state.Version != version || state.Closed == closed {
			return nil, E("conflict", 409)
		}
		closedBy, closedAt := "", ""
		if closed {
			closedBy = a.ID
			closedAt = Time(e.CommandTime(tx))
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(application_id,resource_type,resource_id,item_key) DO UPDATE SET closed=excluded.closed,version=excluded.version,closed_by=excluded.closed_by,closed_at=excluded.closed_at`, canonical.ApplicationID, canonical.Type, canonical.ID, canonical.Key, closed, version+1, closedBy, closedAt)
		if err != nil {
			return nil, err
		}
		return DataLockState{DataResource: resource, Closed: closed, Version: version + 1, ClosedBy: closedBy, ClosedAt: closedAt}, nil
	})
	if err != nil {
		return DataLockState{}, err
	}
	// A retry after a subsequent reopen must never advertise the cached old state.
	current, err := commandActorRead(ctx, e.DB, a)
	if err != nil {
		return DataLockState{}, err
	}
	return ReadDataLock(ctx, e.DB, current, resource)
}

func commandActorRead(ctx context.Context, db *sql.DB, a Actor) (Actor, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return Actor{}, err
	}
	defer tx.Rollback()
	return commandActor(ctx, tx, a)
}

func checkDataResources(ctx context.Context, tx *sql.Tx, resources []DataResource) error {
	seen := map[DataResource]bool{}
	for _, resource := range resources {
		canonical, err := CanonicalDataResource(ctx, tx, resource)
		if err != nil {
			var typed *Error
			if !errors.As(err, &typed) || typed.Code != "not_found" {
				return err
			}
			// The domain callback owns existence validation. Older receipts can
			// also refer to a since-deleted entity; still check its retained lock.
			canonical = resource
			if (canonical.Type == "record" || canonical.Type == "test-order") && canonical.ApplicationID == "results" {
				canonical.ApplicationID = "clinical"
			}
		}
		if seen[canonical] {
			continue
		}
		seen[canonical] = true
		state, err := readDataLock(ctx, tx, canonical)
		if err != nil {
			return err
		}
		if state.Closed {
			return WithDetails(E("data_closed", 423), resource)
		}
	}
	return nil
}

// GuardDataMutation checks a concrete row immediately before a domain changes
// it and adds that row to the immutable receipt so retries recheck its lock.
// Call only within the Engine.Command callback, without acquiring Engine.mu.
func (e *Engine) GuardDataMutation(ctx context.Context, tx *sql.Tx, resources ...DataResource) error {
	if err := checkDataResources(ctx, tx, resources); err != nil {
		return err
	}
	if value, ok := e.commandResources.Load(tx); ok {
		collected := value.(*[]DataResource)
		*collected = append(*collected, resources...)
	}
	return nil
}
