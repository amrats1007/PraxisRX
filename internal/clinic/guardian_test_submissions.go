package clinic

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/misktech/praxisrx/internal/core"
)

const guardianTestSubmitAction = "test.guardian_submit"

func GuardianRequestedTestAccess(ctx context.Context, q core.AccessQueryer, actor core.Actor, id string) error {
	if actor.Portal != "guardian" {
		return core.E("forbidden", 403)
	}
	var patient string
	err := q.QueryRowContext(ctx, `SELECT patient_id FROM test_orders
		WHERE id=? AND `+requestedOrder+` AND EXISTS(
			SELECT 1 FROM visits v WHERE v.id=test_orders.visit_id AND v.patient_id=test_orders.patient_id
		)`, id).Scan(&patient)
	if errors.Is(err, sql.ErrNoRows) {
		return core.E("not_found", 404)
	}
	if err != nil {
		return err
	}
	return binding(ctx, q, actor, patient)
}

const guardianResultFilesSelect = `SELECT json_group_array(json_object('id',id,'name',name,'mediaType',media_type,'size',size))
	FROM (SELECT id,name,media_type,size FROM guardian_test_submission_files f
	WHERE f.test_order_id=test_orders.id AND f.linked=1 AND EXISTS(
		SELECT 1 FROM guardian_test_submissions s WHERE s.test_order_id=f.test_order_id AND s.guardian_id=f.guardian_id
	) ORDER BY f.created_at,f.id)`

const guardianResultFilesColumn = ",(" + guardianResultFilesSelect + ") AS guardian_result_attachments"

func (s *Service) submitGuardianTestResult(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Result        string   `json:"result"`
		Revision      string   `json:"revision,omitempty"`
		AttachmentIDs []string `json:"attachmentIds,omitempty"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	in.Result = strings.TrimSpace(in.Result)
	if (in.Result == "" && len(in.AttachmentIDs) == 0) || len(utf16.Encode([]rune(in.Result))) > 4000 || len(in.AttachmentIDs) > 10 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	ctx, id := r.Context(), r.PathValue("id")
	s.command(w, r, guardianTestSubmitAction, id, in, func(tx *sql.Tx) (any, error) {
		guardian := core.ActorFrom(ctx).ID
		now := s.E.CommandTime(tx)
		if previous, err := time.Parse(time.RFC3339Nano, in.Revision); err == nil && !now.After(previous) {
			now = previous.Add(time.Nanosecond)
		}
		revision := core.Time(now)
		var saved sql.Result
		var err error
		if in.Revision == "" {
			saved, err = tx.ExecContext(ctx, `INSERT INTO guardian_test_submissions(test_order_id,guardian_id,result,submitted_at)
				VALUES(?,?,?,?) ON CONFLICT(test_order_id) DO NOTHING`, id, guardian, in.Result, revision)
		} else {
			saved, err = tx.ExecContext(ctx, `UPDATE guardian_test_submissions SET result=?,submitted_at=?
				WHERE test_order_id=? AND guardian_id=? AND submitted_at=?`, in.Result, revision, id, guardian, in.Revision)
		}
		if err != nil {
			return nil, err
		}
		count, err := saved.RowsAffected()
		if err != nil {
			return nil, err
		}
		if count == 0 {
			return nil, core.E("conflict", 409)
		}
		keep := "[]"
		if len(in.AttachmentIDs) > 0 {
			keep = core.JSON(in.AttachmentIDs)
		}
		if _, err := tx.ExecContext(ctx, `UPDATE guardian_test_submission_files SET linked=1
			WHERE test_order_id=? AND guardian_id=? AND id IN (SELECT value FROM json_each(?))`, id, guardian, keep); err != nil {
			return nil, err
		}
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM guardian_test_submission_files
			WHERE test_order_id=? AND guardian_id=? AND id IN (SELECT value FROM json_each(?))`, id, guardian, keep).Scan(&count); err != nil {
			return nil, err
		}
		if int(count) != len(in.AttachmentIDs) {
			return nil, core.E("invalid_input", 400)
		}
		if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS pending_blob_deletions(blob_key TEXT PRIMARY KEY)`); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO pending_blob_deletions(blob_key)
			SELECT blob_key FROM guardian_test_submission_files WHERE test_order_id=? AND guardian_id=? AND linked=1 AND id NOT IN (SELECT value FROM json_each(?))`, id, guardian, keep); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM guardian_test_submission_files
			WHERE test_order_id=? AND guardian_id=? AND linked=1 AND id NOT IN (SELECT value FROM json_each(?))`, id, guardian, keep); err != nil {
			return nil, err
		}
		if err := postGuardianTestResultMessage(ctx, tx, core.ActorFrom(ctx), id, in.Result, in.AttachmentIDs, in.Revision != "", revision); err != nil {
			return nil, err
		}
		result, err := one(ctx, tx, "SELECT ? AS revision"+guardianResultFilesColumn+" FROM test_orders WHERE id=?", revision, id)
		if err != nil {
			return nil, err
		}
		result["submitted"] = true
		return result, nil
	})
}
