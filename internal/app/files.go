package app

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/documents"
	"github.com/misktech/praxisrx/internal/identity"
	_ "golang.org/x/image/webp"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
	"unicode"
)

type Attachment struct {
	ID          string  `json:"id"`
	PatientID   string  `json:"patientId"`
	RecordID    *string `json:"recordId"`
	TestOrderID *string `json:"testOrderId"`
	ThreadID    *string `json:"threadId"`
	UploadedBy  string  `json:"uploadedBy,omitempty"`
	Name        string  `json:"name"`
	MediaType   string  `json:"mediaType"`
	Size        int64   `json:"size"`
	BlobKey     string  `json:"-"`
	CreatedAt   string  `json:"createdAt"`
}

func (a *App) registerFiles() {
	a.mux.Handle("POST /api/v1/staff/attachments/{id}/remove", a.Auth.Middleware("attachments.delete", a.removeResultAttachment))
	for _, p := range []string{"staff", "guardian"} {
		a.mux.Handle("GET /api/v1/"+p+"/attachments", a.Auth.Middleware("attachments.upload|clinical.read|results.capture|chat.use|payments.read", a.attachments))
		a.mux.Handle("POST /api/v1/"+p+"/attachments", a.Auth.Middleware("attachments.upload|chat.create", a.upload))
		downloadPermission := "attachments.upload|clinical.read|results.capture|chat.use|payments.read"
		a.mux.Handle("GET /api/v1/"+p+"/attachments/{id}", a.Auth.Middleware(downloadPermission, a.download))
	}
}

type sqlQuery interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func (a *App) fileScope(ctx context.Context, q sqlQuery, user core.Actor, patient, record, order, thread, owner string, write bool, attachmentIDs ...string) error {
	if user.Portal == "guardian" && user.ApplicationLevels != nil {
		allowed := false
		switch {
		case record != "" || order != "":
			allowed = guardianFeatureEnabled(user, "guardian-records")
		case thread != "":
			allowed = guardianFeatureEnabled(user, "guardian-chat")
		default:
			allowed = guardianFeatureEnabled(user, "guardian-chat", "guardian-payments", "guardian-records")
			if len(attachmentIDs) == 0 {
				allowed = guardianFeatureEnabled(user, "guardian-chat", "guardian-payments")
			}
		}
		if !allowed {
			return core.E("forbidden", 403)
		}
	}
	if write && user.Portal == "guardian" && record != "" {
		return core.E("forbidden", 403)
	}
	if len(attachmentIDs) == 1 {
		var external string
		err := q.QueryRowContext(ctx, "SELECT external_result_id FROM external_result_files WHERE attachment_id=?", attachmentIDs[0]).Scan(&external)
		if err != nil && err != sql.ErrNoRows {
			return err
		}
		if err == nil {
			if record != "" || order != "" || thread != "" {
				return core.E("not_found", 404)
			}
			return a.externalFileScope(ctx, q, user, patient, external, write)
		}
	}
	if record != "" {
		var kind string
		if err := q.QueryRowContext(ctx, "SELECT kind FROM records WHERE id=?", record).Scan(&kind); err != nil {
			return core.E("not_found", 404)
		}
		if kind == "external_test_result" {
			if write {
				return core.E("use_dedicated_workflow", 409)
			}
			var external string
			if err := q.QueryRowContext(ctx, "SELECT id FROM external_results WHERE record_id=?", record).Scan(&external); err != nil {
				return core.E("not_found", 404)
			}
			if err := a.externalFileScope(ctx, q, user, patient, external, false); err != nil {
				return err
			}
		}
	}
	if user.Portal == "guardian" && record == "" && order == "" && thread == "" {
		if len(attachmentIDs) != 1 || write {
			return core.E("forbidden", 403)
		}
		var proof int
		if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM payment_reports WHERE proof_id=?", attachmentIDs[0]).Scan(&proof); err != nil {
			return err
		}
		if proof == 0 || !guardianFeatureEnabled(user, "guardian-payments") {
			return core.E("forbidden", 403)
		}
	}
	var n int
	if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM patients WHERE id=?", patient).Scan(&n); err != nil {
		return err
	}
	if n != 1 {
		return core.E("not_found", 404)
	}
	if user.Portal == "guardian" {
		if err := guardianAttachmentPatientScope(ctx, q, user.ID, patient); err != nil {
			return err
		}
	} else if !write && (owner != user.ID || !user.Can("attachments.upload")) && !user.Can("clinical.read") && !(order != "" && core.CanAny(user, "results.read|results.capture|results.create")) && !(core.PureThreadAttachment(patient, record, order, thread, "") && core.CanAny(user, "chat.use|chat.create")) {
		if len(attachmentIDs) != 1 || !core.CanAny(user, "payments.read") || record != "" || order != "" || thread != "" {
			return core.E("forbidden", 403)
		}
		if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM payment_reports p JOIN attachments f ON f.id=p.proof_id AND f.patient_id=p.patient_id WHERE f.id=? AND f.patient_id=? AND f.record_id IS NULL AND f.test_order_id IS NULL AND f.thread_id IS NULL AND NOT EXISTS(SELECT 1 FROM external_result_files ef WHERE ef.attachment_id=f.id)", attachmentIDs[0], patient).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return core.E("forbidden", 403)
		}
	}
	if record != "" {
		var actual, status string
		var restricted bool
		if err := q.QueryRowContext(ctx, "SELECT patient_id,status,restricted FROM records WHERE id=?", record).Scan(&actual, &status, &restricted); err != nil || actual != patient {
			return core.E("not_found", 404)
		}
		if write && status != "saved" {
			return core.E("record_not_current", 409)
		}
		if user.Portal == "guardian" && ((status != "saved" && status != "superseded") || restricted) {
			return core.E("not_found", 404)
		}
		if user.Portal == "guardian" {
			if status == "superseded" {
				if err := q.QueryRowContext(ctx, `WITH RECURSIVE descendants(id,status,blocked) AS (
					SELECT id,status,restricted FROM records WHERE id=?
					UNION
					SELECT child.id,child.status,CASE WHEN parent.blocked<>0 OR child.restricted<>0 THEN 1 ELSE 0 END
					FROM records child JOIN descendants parent ON child.source_id=parent.id
					JOIN records root ON root.id=?
					WHERE child.patient_id=root.patient_id AND child.kind=root.kind
						AND COALESCE(child.visit_id,'')=COALESCE(root.visit_id,'')
				) SELECT COUNT(*) FROM descendants WHERE status='saved' AND blocked=0`, record, record).Scan(&n); err != nil {
					return err
				}
				if n == 0 {
					return core.E("not_found", 404)
				}
			}
			if err := q.QueryRowContext(ctx, "WITH RECURSIVE ancestry(id,source_id,restricted) AS (SELECT id,source_id,restricted FROM records WHERE id=? UNION SELECT r.id,r.source_id,r.restricted FROM records r JOIN ancestry s ON s.source_id=r.id) SELECT COUNT(*) FROM ancestry WHERE restricted=1", record).Scan(&n); err != nil {
				return err
			}
			if n > 0 {
				return core.E("not_found", 404)
			}
			if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM records r WHERE r.id=? AND (r.kind<>'test_result' OR EXISTS(SELECT 1 FROM test_orders t WHERE t.id=json_extract(r.body,'$.testOrderId') AND t.patient_id=r.patient_id AND t.status='resulted' AND t.restricted=0))", record).Scan(&n); err != nil {
				return err
			}
			if n != 1 {
				return core.E("not_found", 404)
			}
		}
	}
	if order != "" {
		var actual string
		var status string
		var restricted bool
		if err := q.QueryRowContext(ctx, "SELECT patient_id,restricted,status FROM test_orders WHERE id=?", order).Scan(&actual, &restricted, &status); err != nil || actual != patient {
			return core.E("not_found", 404)
		}
		if write && status != "ordered" && status != "resulted" {
			return core.E("conflict", 409)
		}
		if user.Portal == "guardian" && !write && (restricted || status != "resulted") {
			return core.E("not_found", 404)
		}
		if user.Portal == "guardian" && !write {
			if err := q.QueryRowContext(ctx, "WITH RECURSIVE linked(id,source_id,restricted) AS (SELECT id,source_id,restricted FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? UNION SELECT r.id,r.source_id,r.restricted FROM records r JOIN linked s ON s.source_id=r.id) SELECT COUNT(*) FROM linked WHERE restricted=1", order).Scan(&n); err != nil {
				return err
			}
			if n > 0 {
				return core.E("not_found", 404)
			}
		}
	}
	if thread != "" {
		var actual sql.NullString
		var originalGuardian string
		if err := q.QueryRowContext(ctx, "SELECT patient_id,COALESCE(guardian_id,'') FROM chat_threads WHERE id=?", thread).Scan(&actual, &originalGuardian); err != nil || !actual.Valid || actual.String != patient {
			return core.E("not_found", 404)
		}
		if originalGuardian != "" {
			if err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM chat_members m JOIN users u ON u.id=m.user_id JOIN bindings b ON b.guardian_id=u.id WHERE m.thread_id=? AND u.id=? AND u.portal='guardian' AND u.active=1 AND b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>''`, thread, originalGuardian, patient).Scan(&n); err != nil {
				return err
			}
			if n < 1 {
				return core.E("not_found", 404)
			}
		}
		if err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM chat_members WHERE thread_id=? AND user_id=?", thread, user.ID).Scan(&n); err != nil {
			return err
		}
		if n != 1 {
			return core.E("not_found", 404)
		}
	}
	if user.Portal == "guardian" && !write && record == "" && order == "" && thread == "" && owner != user.ID {
		return core.E("not_found", 404)
	}
	return nil
}
func (a *App) attachments(w http.ResponseWriter, r *http.Request) {
	patient := r.URL.Query().Get("patientId")
	thread := r.URL.Query().Get("threadId")
	visit := r.URL.Query().Get("visitId")
	record := r.URL.Query().Get("recordId")
	order := r.URL.Query().Get("testOrderId")
	user := core.ActorFrom(r.Context())
	if patient == "" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := a.Engine.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	// Validate the requested original identity first. Staff grouping changes only
	// the query seed, never a returned file's immutable patient/source identity.
	if user.Portal == "staff" && thread == "" {
		var exists int
		if err = tx.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM patients WHERE id=?`, patient).Scan(&exists); err == nil && exists == 0 {
			err = core.E("not_found", 404)
		}
	} else if user.Portal == "guardian" && thread == "" {
		// A mixed attachment list authorizes the patient here and each returned
		// file's feature below. A records-only reader cannot read standalone files.
		err = guardianAttachmentPatientScope(r.Context(), tx, user.ID, patient)
	} else {
		err = a.fileScope(r.Context(), tx, user, patient, "", "", thread, user.ID, false)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	where := "patient_id=?"
	if user.Portal == "staff" && thread == "" {
		patient, err = identity.CanonicalPatient(r.Context(), tx, patient)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				err = core.E("not_found", 404)
			} else if errors.Is(err, identity.ErrIdentityCycle) {
				err = core.E("invalid_patient_identity", 409)
			}
			core.Fail(w, r, err)
			return
		}
		where = "patient_id IN (WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT id FROM family)"
	}
	if thread != "" {
		where += " AND thread_id=?"
	}
	if visit != "" {
		where += " AND (record_id IN (SELECT id FROM records WHERE visit_id=?) OR test_order_id IN (SELECT id FROM test_orders WHERE visit_id=?))"
	}
	if record != "" {
		where += " AND record_id=?"
	}
	if order != "" {
		where += " AND test_order_id=?"
	}
	out := []Attachment{}
	eligible := 0
	rawOffset := 0
	for len(out) <= limit {
		args := []any{patient}
		if thread != "" {
			args = append(args, thread)
		}
		if visit != "" {
			args = append(args, visit, visit)
		}
		if record != "" {
			args = append(args, record)
		}
		if order != "" {
			args = append(args, order)
		}
		args = append(args, rawOffset)
		rs, readErr := tx.QueryContext(r.Context(), "SELECT id,patient_id,record_id,test_order_id,thread_id,uploaded_by,name,media_type,size,blob_key,created_at FROM attachments WHERE "+where+" ORDER BY created_at DESC,id DESC LIMIT 200 OFFSET ?", args...)
		if readErr != nil {
			core.Fail(w, r, readErr)
			return
		}
		batch := []Attachment{}
		for rs.Next() {
			var v Attachment
			if readErr = rs.Scan(&v.ID, &v.PatientID, &v.RecordID, &v.TestOrderID, &v.ThreadID, &v.UploadedBy, &v.Name, &v.MediaType, &v.Size, &v.BlobKey, &v.CreatedAt); readErr != nil {
				rs.Close()
				core.Fail(w, r, readErr)
				return
			}
			batch = append(batch, v)
		}
		readErr = rs.Err()
		rs.Close()
		if readErr != nil {
			core.Fail(w, r, readErr)
			return
		}
		// Close each bounded candidate batch before nested scope queries. Apply
		// original file/order/thread/financial/external authority before page offsets.
		for _, v := range batch {
			scopeErr := a.fileScope(r.Context(), tx, user, v.PatientID, str(v.RecordID), str(v.TestOrderID), str(v.ThreadID), v.UploadedBy, false, v.ID)
			if scopeErr != nil {
				var domain *core.Error
				if errors.As(scopeErr, &domain) && (domain.Status == 403 || domain.Status == 404) {
					continue
				}
				core.Fail(w, r, scopeErr)
				return
			}
			eligible++
			if eligible <= offset {
				continue
			}
			if user.Portal == "guardian" {
				v.UploadedBy = ""
			}
			out = append(out, v)
			if len(out) > limit {
				break
			}
		}
		if len(batch) < 200 || len(out) > limit {
			break
		}
		rawOffset += len(batch)
	}
	core.ReplyPage(w, limit, offset, out)
}

func str(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
func nullable(v string) any {
	if v == "" {
		return nil
	}
	return v
}
func (a *App) upload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 26<<20)
	if err := r.ParseMultipartForm(26 << 20); err != nil {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, header, err := r.FormFile("file")
	if err != nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	defer file.Close()
	content, err := io.ReadAll(io.LimitReader(file, 25<<20+1))
	if err != nil || len(content) == 0 || len(content) > 25<<20 {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	media := http.DetectContentType(content)
	switch media {
	case "image/jpeg", "image/png", "image/webp":
		cfg, _, err := image.DecodeConfig(bytes.NewReader(content))
		if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 20000000 {
			core.Fail(w, r, core.E("invalid_image", 400))
			return
		}
		im, _, err := image.Decode(bytes.NewReader(content))
		if err != nil {
			core.Fail(w, r, core.E("invalid_image", 400))
			return
		}
		var normalized bytes.Buffer
		if media == "image/jpeg" {
			err = jpeg.Encode(&normalized, im, &jpeg.Options{Quality: 95})
		} else {
			media = "image/png"
			err = png.Encode(&normalized, im)
		}
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		content = normalized.Bytes()
	case "application/pdf":
		if err := documents.ValidateUploadedPDF(content); err != nil {
			core.Fail(w, r, err)
			return
		}
	default:
		core.Fail(w, r, core.E("attachment_type", 400))
		return
	}
	if len(content) > 25<<20 {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	patient, record, order, thread := r.FormValue("patientId"), r.FormValue("recordId"), r.FormValue("testOrderId"), r.FormValue("threadId")
	external := r.FormValue("externalResultId")
	resultVisit := r.FormValue("resultVisitId")
	if external != "" && (record != "" || order != "" || thread != "") {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	reason := strings.TrimSpace(r.FormValue("reason"))
	if len(reason) > 2000 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	user := core.ActorFrom(r.Context())
	if resultVisit != "" && (order == "" || user.Portal != "staff") {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	pureThread := core.PureThreadAttachment(patient, record, order, thread, external)
	if user.Portal == "staff" && !user.Can("attachments.upload") && !pureThread {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if external != "" {
		if err := a.externalFileScope(r.Context(), a.Engine.DB, user, patient, external, true); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	if err := a.fileScope(r.Context(), a.Engine.DB, user, patient, record, order, thread, user.ID, true); err != nil {
		core.Fail(w, r, err)
		return
	}
	var originalGuardian string
	if pureThread {
		if err := a.Engine.DB.QueryRowContext(r.Context(), "SELECT COALESCE(guardian_id,'') FROM chat_threads WHERE id=?", thread).Scan(&originalGuardian); err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	name := strings.Map(func(ch rune) rune {
		if unicode.IsControl(ch) {
			return -1
		}
		return ch
	}, filepath.Base(header.Filename))
	if len(name) > 200 {
		name = "document"
	}
	if name == "" {
		name = "document"
	}
	hash := ContentHash(content)
	action, resource := "attachment.upload", patient
	if order != "" {
		action, resource = "test.attachment", order
	}
	if external != "" {
		action, resource = "external.attachment", external
	}
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		if pureThread {
			var currentGuardian string
			if err := tx.QueryRowContext(r.Context(), "SELECT COALESCE(guardian_id,'') FROM chat_threads WHERE id=?", thread).Scan(&currentGuardian); err != nil {
				return core.E("not_found", 404)
			}
			if currentGuardian != originalGuardian {
				return core.E("chat_review_required", 409)
			}
		}
		var previous, externalPatient, externalID string
		err := tx.QueryRowContext(r.Context(), `SELECT json_extract(c.response,'$.id'),f.patient_id,ef.external_result_id FROM commands c JOIN attachments f ON f.id=json_extract(c.response,'$.id') JOIN external_result_files ef ON ef.attachment_id=f.id WHERE c.actor_id=? AND c.command_key=?`, user.ID, core.Key(r)).Scan(&previous, &externalPatient, &externalID)
		if err != nil && err != sql.ErrNoRows {
			return err
		}
		if err == nil {
			if err = a.externalFileScope(r.Context(), tx, user, externalPatient, externalID, false); err != nil {
				return err
			}
		}
		if external != "" {
			if err := a.externalFileScope(r.Context(), tx, user, patient, external, true); err != nil {
				return err
			}
		}
		return a.fileScope(r.Context(), tx, user, patient, record, order, thread, user.ID, true)
	})
	commandBody := map[string]any{"patientId": patient, "recordId": record, "testOrderId": order, "threadId": thread, "externalResultId": external, "hash": hash, "name": name, "reason": reason}
	if pureThread {
		commandBody["guardianId"] = originalGuardian
	}
	if resultVisit != "" {
		commandBody["resultVisitId"] = resultVisit
	}
	result, err := a.Engine.Command(ctx, user, core.Key(r), action, resource, commandBody, func(tx *sql.Tx) (any, error) {
		if err := a.fileScope(r.Context(), tx, user, patient, record, order, thread, user.ID, true); err != nil {
			return nil, err
		}
		captureVisit := ""
		if order != "" {
			var err error
			captureVisit, err = core.ResultCaptureVisit(ctx, tx, patient, order, resultVisit)
			if err != nil {
				return nil, err
			}
		}
		key, err := a.Vault.Put(content)
		if err != nil {
			return nil, err
		}
		id := core.ID()
		_, err = tx.Exec("INSERT INTO attachments(id,patient_id,record_id,test_order_id,thread_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)", id, patient, nullable(record), nullable(order), nullable(thread), user.ID, name, media, len(content), key, core.Time(a.Engine.Now()))
		if err != nil {
			return nil, err
		}
		if order != "" {
			if err = a.attachOrderResult(r.Context(), tx, user, patient, order, reason, captureVisit); err != nil {
				return nil, err
			}
		}
		if external != "" {
			if err = a.linkExternalFile(r.Context(), tx, user, patient, external, id); err != nil {
				return nil, err
			}
		}
		return map[string]any{"id": id, "name": name, "mediaType": media, "size": len(content)}, nil
	})
	core.Handle(w, r, result, err)
}
func (a *App) download(w http.ResponseWriter, r *http.Request) {
	var v Attachment
	err := a.Engine.DB.QueryRow("SELECT id,patient_id,record_id,test_order_id,thread_id,uploaded_by,name,media_type,size,blob_key,created_at FROM attachments WHERE id=?", r.PathValue("id")).Scan(&v.ID, &v.PatientID, &v.RecordID, &v.TestOrderID, &v.ThreadID, &v.UploadedBy, &v.Name, &v.MediaType, &v.Size, &v.BlobKey, &v.CreatedAt)
	if err != nil {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	user := core.ActorFrom(r.Context())
	if err = a.fileScope(r.Context(), a.Engine.DB, user, v.PatientID, str(v.RecordID), str(v.TestOrderID), str(v.ThreadID), v.UploadedBy, false, v.ID); err != nil {
		core.Fail(w, r, err)
		return
	}
	content, err := a.Vault.Get(v.BlobKey)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", v.MediaType)
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": v.Name}))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Write(content)
}

// Every document submission is a saved result revision. Ancestry retains
// earlier visibility restrictions without a separate approval transition.
func (a *App) attachOrderResult(ctx context.Context, tx *sql.Tx, user core.Actor, patient, order, reason, captureVisit string) error {
	var visit, raw, status string
	var version int64
	var restricted bool
	if err := tx.QueryRowContext(ctx, "SELECT COALESCE(visit_id,''),result,status,version,restricted FROM test_orders WHERE id=? AND patient_id=?", order, patient).Scan(&visit, &raw, &status, &version, &restricted); err != nil {
		return err
	}
	if status != "ordered" && status != "resulted" {
		return core.E("conflict", 409)
	}
	source := ""
	err := tx.QueryRowContext(ctx, "SELECT id FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? ORDER BY COALESCE(json_extract(body,'$.orderVersion'),0) DESC,created_at DESC,id DESC LIMIT 1", order).Scan(&source)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	rows, err := tx.QueryContext(ctx, "SELECT id FROM attachments WHERE test_order_id=? AND patient_id=? ORDER BY created_at,id", order, patient)
	if err != nil {
		return err
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	if len(ids) == 0 {
		return core.E("invalid_input", 400)
	}
	body := map[string]any{"testOrderId": order, "attachmentIds": ids, "orderVersion": version + 1, "revisionReason": reason}
	if captureVisit != "" {
		body["resultVisitId"] = captureVisit
	}
	if raw != "" {
		var result any
		if err = json.Unmarshal([]byte(raw), &result); err != nil {
			return err
		}
		body["result"] = result
	}
	if _, err = tx.ExecContext(ctx, "UPDATE records SET status='superseded' WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? AND status='saved'", order); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, "UPDATE test_orders SET status='resulted',version=version+1 WHERE id=? AND version=? AND status IN ('ordered','resulted')", order, version)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return core.E("conflict", 409)
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO records(id,patient_id,visit_id,kind,body,status,restricted,source_id,created_by,created_at) VALUES(?,?,?,'test_result',?,'saved',?,?,?,?)", core.ID(), patient, nullable(visit), core.JSON(body), restricted, nullable(source), user.ID, core.Time(a.Engine.Now()))
	return err
}
