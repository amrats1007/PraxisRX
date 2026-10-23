package clinic

import (
	"context"
	"encoding/json"

	"github.com/misktech/praxisrx/internal/core"
)

// Chat eligibility is always based on the saved live role/overrides. Raw grants
// remain the exact legacy source only while the account is unconverted.
func chatMemberActor(ctx context.Context, q queryer, id string) (core.Actor, bool, error) {
	a := core.Actor{ID: id}
	var raw string
	var active, restricted int
	if err := q.QueryRowContext(ctx, "SELECT portal,permissions,active,must_change FROM users WHERE id=?", id).Scan(&a.Portal, &raw, &active, &restricted); err != nil {
		return a, false, err
	}
	if err := json.Unmarshal([]byte(raw), &a.Permissions); err != nil {
		return a, false, err
	}
	a.Restricted = restricted != 0
	if err := core.ApplyApplicationAccess(ctx, q, &a); err != nil {
		return a, false, err
	}
	return a, active == 1, nil
}
