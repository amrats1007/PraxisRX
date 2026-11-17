package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
)

var receptionPreferencesPermission = core.PermissionEntry("queue.read|queue.manage|visits.manage|visits.intake|appointments.manage|results.capture|payments.record")
var receptionQueuePermission = core.PermissionEntry("queue.read|queue.manage|visits.manage")

func receptionQueueRead(a core.Actor) bool {
	return a.Portal == "staff" && canAny(a, core.ReadPermissionEntry(receptionQueuePermission))
}
func receptionQueueManage(a core.Actor) bool {
	return a.Portal == "staff" && canAny(a, "queue.manage|visits.manage")
}
func receptionFinancialRead(a core.Actor) bool {
	return canAny(a, core.ReadPermissionEntry("payments.record|refunds.request|refunds.approve|refunds.execute|reports.read"))
}
func receptionPaymentChoiceRead(a core.Actor) bool {
	return a.Portal == "staff" && canAny(a, core.ReadPermissionEntry("queue.read|queue.manage|visits.manage|appointments.manage|visits.intake|clinical.read"))
}
func receptionPreparationRead(a core.Actor) bool {
	return core.CanAny(a, core.ReadPermissionEntry("visits.intake|clinical.read"))
}

func receptionStoredActor(ctx context.Context, tx *sql.Tx, id string) (core.Actor, error) {
	current := core.Actor{ID: id}
	var raw string
	var active, restricted int
	if err := tx.QueryRowContext(ctx, `SELECT portal,permissions,active,must_change FROM users WHERE id=?`, id).Scan(&current.Portal, &raw, &active, &restricted); err != nil {
		return current, err
	}
	current.Restricted = restricted != 0
	if active != 1 || current.Portal != "staff" || json.Unmarshal([]byte(raw), &current.Permissions) != nil {
		return current, core.E("forbidden", 403)
	}
	// Role-based accounts store no direct grants; project the current role's
	// application levels exactly as session authentication does.
	if err := core.ApplyApplicationAccess(ctx, tx, &current); err != nil {
		return current, err
	}
	return current, nil
}

// receptionCommandAuthority explicitly checks all required permissions (AND).
// The middleware pipe contract is OR; this transaction check also runs on replay.
func receptionCommandAuthority(ctx context.Context, a core.Actor, anyPermissions string, allPermissions ...string) context.Context {
	return core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		current, err := receptionStoredActor(ctx, tx, a.ID)
		if err != nil {
			return err
		}
		if !canAny(current, anyPermissions) {
			return core.E("forbidden", 403)
		}
		for _, permission := range allPermissions {
			if !current.Can(permission) {
				return core.E("forbidden", 403)
			}
		}
		return nil
	})
}
