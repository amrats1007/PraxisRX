package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
)

const receptionPreferencesPermission = "queue.read|queue.manage|visits.manage|visits.intake|appointments.manage|results.capture|payments.record|payments.verify"
const receptionQueuePermission = "queue.read|queue.manage|visits.manage"

func receptionQueueRead(a core.Actor) bool {
	return a.Portal == "staff" && canAny(a, receptionQueuePermission)
}
func receptionQueueManage(a core.Actor) bool {
	return a.Portal == "staff" && canAny(a, "queue.manage|visits.manage")
}
func receptionFinancialRead(a core.Actor) bool {
	return canAny(a, "payments.record|payments.verify|refunds.request|refunds.approve|refunds.execute|reports.read")
}
func receptionPreparationRead(a core.Actor) bool {
	return a.Can("visits.intake") || a.Can("clinical.read")
}

// receptionCommandAuthority explicitly checks all required permissions (AND).
// The middleware pipe contract is OR; this transaction check also runs on replay.
func receptionCommandAuthority(ctx context.Context, a core.Actor, anyPermissions string, allPermissions ...string) context.Context {
	return core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		var portal, raw string
		var active, restricted int
		if err := tx.QueryRowContext(ctx, `SELECT portal,permissions,active,must_change FROM users WHERE id=?`, a.ID).Scan(&portal, &raw, &active, &restricted); err != nil {
			return err
		}
		current := core.Actor{ID: a.ID, Portal: portal, Restricted: restricted != 0}
		if active != 1 || portal != "staff" || json.Unmarshal([]byte(raw), &current.Permissions) != nil {
			return core.E("forbidden", 403)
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
