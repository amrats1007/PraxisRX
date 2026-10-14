package clinic

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
)

// Resolve the grouping root only for staff aggregate reads. Returned row IDs and
// exact visit/record/guardian anchors remain original; callers keep those predicates.
func staffFamilyRoot(ctx context.Context, q queryer, id string) (string, error) {
	root, err := identity.CanonicalPatient(ctx, q, id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.E("not_found", 404)
	}
	if errors.Is(err, identity.ErrIdentityCycle) {
		return "", core.E("invalid_patient_identity", 409)
	}
	return root, err
}
