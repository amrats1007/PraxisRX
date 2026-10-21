package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
)

const clinicalDirectSaveMigration = "clinical-direct-save-v1"

// Retired receipt requirements must remain impossible to assign. Dropping an
// entire requirement would make a historical privileged receipt permissionless.
const retiredClinicalApprovalPermission = "retired.clinical-approval"

// Open runs this inside its schema-upgrade transaction. Record identities,
// content, versions, stock movements and immutable command/PDF snapshots stay
// intact. Formerly private content retains privacy through ordinary restrictions.
func applyClinicalDirectSave(ctx context.Context, tx *sql.Tx) error {
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, clinicalDirectSaveMigration).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`UPDATE records SET restricted=1,restriction_reason=CASE WHEN trim(restriction_reason)='' THEN 'بيانات محفوظة سابقًا بخصوصية المريض' ELSE restriction_reason END
		 WHERE status='draft' OR id IN (SELECT record_id FROM external_results WHERE status='captured')`,
		`UPDATE test_orders SET restricted=1 WHERE status IN ('resulted','result_received')`,
		`UPDATE records SET status='saved' WHERE status IN ('draft','signed')`,
		// A source can also anchor a snapshot copied into a different visit. Only
		// replacement revisions within the same visit supersede their parent.
		`UPDATE records AS parent SET status='superseded' WHERE parent.status='saved' AND EXISTS (
		 SELECT 1 FROM records AS child WHERE child.source_id=parent.id AND child.id<>parent.id
		 AND child.patient_id=parent.patient_id AND child.kind=parent.kind
		 AND child.visit_id IS parent.visit_id AND child.status IN ('saved','superseded'))`,
		`UPDATE test_orders SET status='resulted' WHERE status IN ('reviewed','result_received')`,
		`UPDATE external_results SET status='captured' WHERE status='reviewed_signed'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return fmt.Errorf("clinical direct save: %w", err)
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT id,portal,permissions FROM users`)
	if err != nil {
		return err
	}
	type grantUpdate struct{ id, permissions string }
	updates := []grantUpdate{}
	for rows.Next() {
		var id, portal, raw string
		if err := rows.Scan(&id, &portal, &raw); err != nil {
			rows.Close()
			return err
		}
		next, changed, err := directSaveGrants(raw, portal == "staff")
		if err != nil {
			rows.Close()
			return fmt.Errorf("clinical direct save grants: %w", err)
		}
		if changed {
			updates = append(updates, grantUpdate{id, next})
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, update := range updates {
		if _, err := tx.ExecContext(ctx, `UPDATE users SET permissions=? WHERE id=?`, update.permissions, update.id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, update.id); err != nil {
			return err
		}
	}
	if err := retireTaskCommandMetadata(ctx, tx, "command_permissions", "requirements", withoutClinicalApprovalRequirements); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, clinicalDirectSaveMigration)
	return err
}

func directSaveGrants(raw string, staff bool) (string, bool, error) {
	var previous []string
	if err := json.Unmarshal([]byte(raw), &previous); err != nil {
		return "", false, err
	}
	next := []string{}
	seen := map[string]bool{}
	retired := false
	for _, permission := range previous {
		if permission == "clinical.sign" {
			retired = true
			continue
		}
		next = append(next, permission)
		seen[permission] = true
	}
	if !retired {
		return raw, false, nil
	}
	// Finishing a consultation is operational; the former signing grant must
	// never expand to record creation/editing, restriction or queue management.
	if staff && !seen["*"] {
		for _, permission := range []string{"visits.finish", "results.read"} {
			if !seen[permission] {
				next = append(next, permission)
				seen[permission] = true
			}
		}
	}
	encoded, err := json.Marshal(next)
	return string(encoded), true, err
}

func withoutClinicalApprovalRequirements(raw string) (string, bool, error) {
	return filterTaskMetadata(raw, func(clause string) (string, bool) {
		permissions := []string{}
		changed := false
		for _, permission := range strings.Split(clause, "|") {
			if permission == "clinical.sign" {
				changed = true
				continue
			}
			permissions = append(permissions, permission)
		}
		if !changed {
			return clause, true
		}
		if len(permissions) == 0 {
			return retiredClinicalApprovalPermission, true
		}
		return strings.Join(permissions, "|"), true
	})
}
