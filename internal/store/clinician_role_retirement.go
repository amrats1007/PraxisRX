package store

import (
	"context"
	"database/sql"
)

// applyClinicianRoleRetirement removes the short-lived "Doctor & Reception"
// role. Access to the combined clinic workspace now comes from a role's own
// clinic workspace applications, so any account or custom role that used it
// returns to the doctor role and its saved built-in grants are discarded.
func applyClinicianRoleRetirement(ctx context.Context, tx *sql.Tx) error {
	for _, statement := range []string{
		`UPDATE staff_workspace_roles SET workspace_role='doctor' WHERE workspace_role='clinician'`,
		`UPDATE system_role_definitions SET base_role='doctor',version=version+1 WHERE base_role='clinician'`,
		`DELETE FROM system_role_scope_grants WHERE role_id='clinician'`,
		`DELETE FROM system_role_grants WHERE role_id='clinician'`,
		`DELETE FROM system_role_customizations WHERE role_id='clinician'`,
		`DELETE FROM system_roles WHERE id='clinician'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}
