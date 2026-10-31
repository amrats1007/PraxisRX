package app

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
)

// Resolve external links before uploader/proof exceptions. The optional write
// state is deliberately checked only on mutation, so safe cached uploads replay.
func (a *App) externalFileScope(ctx context.Context, q sqlQuery, user core.Actor, patient, id string, write bool) error {
	if !guardianFeatureEnabled(user, "guardian-records") {
		return core.E("forbidden", 403)
	}
	if user.Portal == "staff" {
		if write && !core.CanAny(user, "results.capture|results.create") || !write && !core.CanAny(user, "results.read|results.capture|results.create") && !user.Can("clinical.read") {
			return core.E("forbidden", 403)
		}
	} else if write {
		return core.E("forbidden", 403)
	}
	query := `SELECT COUNT(*) FROM external_results x JOIN records r ON r.id=x.record_id WHERE x.id=? AND x.patient_id=? AND r.kind='external_test_result' AND ` + core.ExternalRecordIntegrity
	args := []any{id, patient}
	if user.Portal == "guardian" {
		query += " AND " + core.ExternalGuardianRecord + ` AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=x.patient_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)`
		args = append(args, user.ID)
	}
	var n int
	if err := q.QueryRowContext(ctx, query, args...).Scan(&n); err != nil {
		return err
	}
	if n != 1 {
		return core.E("not_found", 404)
	}
	return nil
}
func (a *App) linkExternalFile(ctx context.Context, tx *sql.Tx, user core.Actor, patient, external, id string) error {
	if err := a.externalFileScope(ctx, tx, user, patient, external, true); err != nil {
		return err
	}
	var record, status string
	var version int64
	if err := tx.QueryRowContext(ctx, `SELECT x.record_id,x.status,x.version FROM external_results x JOIN records r ON r.id=x.record_id WHERE x.id=? AND r.status='saved'`, external).Scan(&record, &status, &version); err != nil {
		return core.E("record_not_current", 409)
	}
	if status != "captured" {
		return core.E("record_not_current", 409)
	}
	var used int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM payment_reports WHERE proof_id=?`, id).Scan(&used); err != nil {
		return err
	}
	if used != 0 {
		return core.E("invalid_proof", 400)
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO external_result_files(attachment_id,external_result_id) VALUES(?,?)`, id, external); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE records SET body=json_set(body,'$.attachmentIds',json_insert(COALESCE(json_extract(body,'$.attachmentIds'),'[]'),'$[#]',?)),version=version+1 WHERE id=? AND status='saved'`, id, record); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `UPDATE external_results SET version=version+1 WHERE id=? AND version=? AND status='captured'`, external, version)
	return err
}
