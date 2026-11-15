package app

import (
	"context"
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

func (a *App) removeResultAttachment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PatientID        string `json:"patientId"`
		TestOrderID      string `json:"testOrderId"`
		ExternalResultID string `json:"externalResultId"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.PatientID == "" || (in.TestOrderID == "") == (in.ExternalResultID == "") {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	user := core.ActorFrom(r.Context())
	if user.Portal != "staff" {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	authorize := func(ctx context.Context, tx *sql.Tx) error {
		if in.ExternalResultID != "" {
			return a.externalFileScope(ctx, tx, user, in.PatientID, in.ExternalResultID, true)
		}
		return a.fileScope(ctx, tx, user, in.PatientID, "", in.TestOrderID, user.ID, false)
	}
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error { return authorize(r.Context(), tx) })
	id := r.PathValue("id")
	result, err := a.Engine.Command(ctx, user, core.Key(r), "attachment.remove", id, in, func(tx *sql.Tx) (any, error) {
		if err := authorize(ctx, tx); err != nil {
			return nil, err
		}
		var patient, record, order, external string
		err := tx.QueryRowContext(ctx, `SELECT f.patient_id,COALESCE(f.record_id,''),COALESCE(f.test_order_id,''),COALESCE(ef.external_result_id,'') FROM attachments f LEFT JOIN external_result_files ef ON ef.attachment_id=f.id WHERE f.id=?`, id).Scan(&patient, &record, &order, &external)
		if err == sql.ErrNoRows {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		linkedExternal := external
		if external != "" && external != in.ExternalResultID && in.ExternalResultID != "" {
			var valid int
			err = tx.QueryRowContext(ctx, `WITH RECURSIVE chain(id,source_id,patient_id,visit_id,record_id) AS (
 SELECT id,source_id,patient_id,visit_id,record_id FROM external_results WHERE id=?
 UNION SELECT p.id,p.source_id,p.patient_id,p.visit_id,p.record_id FROM external_results p JOIN chain c ON c.source_id=p.id
 ) SELECT COUNT(*) FROM chain WHERE id=? AND NOT EXISTS(SELECT 1 FROM chain c JOIN records r ON r.id=c.record_id WHERE c.patient_id<>? OR NOT (`+core.ExternalRecordIntegrity+`))`, in.ExternalResultID, external, patient).Scan(&valid)
			if err != nil {
				return nil, err
			}
			if valid == 1 {
				external = in.ExternalResultID
			}
		}
		if patient != in.PatientID || order != in.TestOrderID || external != in.ExternalResultID || record != "" {
			return nil, core.E("not_found", 404)
		}
		var proof int
		if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM payment_reports WHERE proof_id=?`, id).Scan(&proof); err != nil {
			return nil, err
		}
		if proof != 0 {
			return nil, core.E("conflict", 409)
		}
		if external != "" {
			var state, recordID string
			if err = tx.QueryRowContext(ctx, `SELECT x.status,x.record_id FROM external_results x JOIN records r ON r.id=x.record_id WHERE x.id=? AND r.status='saved'`, external).Scan(&state, &recordID); err != nil {
				return nil, core.E("record_not_current", 409)
			}
			if state != "captured" {
				return nil, core.E("record_not_current", 409)
			}
			var result string
			var remaining int
			if err = tx.QueryRowContext(ctx, `SELECT result FROM external_results WHERE id=?`, external).Scan(&result); err != nil {
				return nil, err
			}
			if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM attachments a JOIN records r ON r.id=? JOIN json_each(r.body,'$.attachmentIds') j ON j.value=a.id WHERE a.id<>?`, recordID, id).Scan(&remaining); err != nil {
				return nil, err
			}
			if remaining == 0 && !core.ResultHasContent([]byte(result)) {
				return nil, core.E("result_content_required", 400)
			}
			if err = removeResultFileReferences(ctx, tx, id, `kind='external_test_result' AND patient_id=?`, patient); err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, `DELETE FROM external_result_files WHERE attachment_id=? AND external_result_id=?`, id, linkedExternal); err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, `UPDATE external_results SET version=version+1 WHERE id=?`, external); err != nil {
				return nil, err
			}
		} else {
			var state string
			if err = tx.QueryRowContext(ctx, `SELECT status FROM test_orders WHERE id=? AND patient_id=?`, order, patient).Scan(&state); err != nil {
				return nil, core.E("not_found", 404)
			}
			if state != "ordered" && state != "resulted" {
				return nil, core.E("conflict", 409)
			}
			var result string
			var remaining int
			if err = tx.QueryRowContext(ctx, `SELECT result FROM test_orders WHERE id=?`, order).Scan(&result); err != nil {
				return nil, err
			}
			if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM attachments WHERE test_order_id=? AND id<>?`, order, id).Scan(&remaining); err != nil {
				return nil, err
			}
			if state == "resulted" && remaining == 0 && !core.ResultHasContent([]byte(result)) {
				return nil, core.E("result_content_required", 400)
			}
			if err = removeResultFileReferences(ctx, tx, id, `kind='test_result' AND json_extract(body,'$.testOrderId')=?`, order); err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, `UPDATE test_orders SET version=version+1 WHERE id=?`, order); err != nil {
				return nil, err
			}
		}
		if _, err = tx.ExecContext(ctx, `DELETE FROM attachments WHERE id=?`, id); err != nil {
			return nil, err
		}
		return map[string]any{"id": id, "removed": true}, nil
	})
	core.Handle(w, r, result, err)
}

func removeResultFileReferences(ctx context.Context, tx *sql.Tx, file, where, source string) error {
	_, err := tx.ExecContext(ctx, `UPDATE records SET body=json_set(body,'$.attachmentIds',json((SELECT json_group_array(value) FROM json_each(records.body,'$.attachmentIds') WHERE value<>?))),version=version+1 WHERE `+where+` AND EXISTS(SELECT 1 FROM json_each(records.body,'$.attachmentIds') WHERE value=?)`, file, source, file)
	return err
}
