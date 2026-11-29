package app

import (
	"database/sql"
	"errors"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
)

func (a *App) registerGuardianTestSubmissionFiles() {
	const path = "/test-orders/{id}/submission-files"
	mw := a.Auth.Middleware
	a.mux.Handle("POST /api/v1/guardian"+path, mw("", a.stageGuardianTestFile))
	a.mux.Handle("GET /api/v1/guardian"+path+"/{file}", mw("", a.downloadGuardianTestFile))
	a.mux.Handle("GET /api/v1/staff"+path+"/{file}", mw("clinical.read|clinical.write|results.capture", a.downloadGuardianTestFile))
}

func (a *App) stageGuardianTestFile(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	user := core.ActorFrom(ctx)
	authorize := func(q core.AccessQueryer) error {
		if err := clinic.GuardianRequestedTestAccess(ctx, q, user, id); err != nil {
			return err
		}
		var otherOwner bool
		err := q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM guardian_test_submissions WHERE test_order_id=? AND guardian_id<>?)`, id, user.ID).Scan(&otherOwner)
		if err == nil && otherOwner {
			return core.E("conflict", 409)
		}
		return err
	}
	if err := authorize(a.Engine.DB); err != nil {
		core.Fail(w, r, err)
		return
	}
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
	raw, err := io.ReadAll(io.LimitReader(file, (25<<20)+1))
	if err != nil {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	media, content, err := validateUploadedFile(ctx, raw)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	name := strings.Map(func(ch rune) rune {
		if unicode.IsControl(ch) {
			return -1
		}
		return ch
	}, filepath.Base(header.Filename))
	if name == "" || name == "." || len(name) > 200 {
		name = "document"
	}
	ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error { return authorize(tx) })
	var blob string
	payload := map[string]string{"name": name, "hash": ContentHash(content)}
	result, err := a.Engine.Command(ctx, user, core.Key(r), "test.guardian_stage_file", id, payload, func(tx *sql.Tx) (any, error) {
		now := a.Engine.CommandTime(tx)
		cutoff := core.Time(now.Add(-24 * time.Hour))
		if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS pending_blob_deletions(blob_key TEXT PRIMARY KEY)`); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO pending_blob_deletions(blob_key)
			SELECT blob_key FROM guardian_test_submission_files WHERE guardian_id=? AND linked=0 AND julianday(created_at)<julianday(?)`, user.ID, cutoff); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM guardian_test_submission_files WHERE guardian_id=? AND linked=0 AND julianday(created_at)<julianday(?)`, user.ID, cutoff); err != nil {
			return nil, err
		}
		var staged int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM guardian_test_submission_files WHERE guardian_id=? AND linked=0`, user.ID).Scan(&staged); err != nil {
			return nil, err
		}
		if staged >= 60 {
			return nil, core.E("too_many_files", 409)
		}
		blob, err = a.Vault.Put(content)
		if err != nil {
			return nil, err
		}
		fileID := core.ID()
		if _, err := tx.ExecContext(ctx, `INSERT INTO guardian_test_submission_files(id,test_order_id,guardian_id,name,media_type,size,blob_key,created_at)
			VALUES(?,?,?,?,?,?,?,?)`, fileID, id, user.ID, name, media, len(content), blob, core.Time(now)); err != nil {
			return nil, err
		}
		return map[string]any{"id": fileID, "name": name, "mediaType": media, "size": len(content)}, nil
	})
	if err != nil && blob != "" {
		_ = a.Vault.Delete(blob)
	}
	core.Handle(w, r, result, err)
}

func (a *App) downloadGuardianTestFile(w http.ResponseWriter, r *http.Request) {
	ctx, id, fileID := r.Context(), r.PathValue("id"), r.PathValue("file")
	user := core.ActorFrom(ctx)
	var name, media, blob string
	authorize := func(q core.AccessQueryer) error {
		if user.Portal == "guardian" {
			if err := clinic.GuardianRequestedTestAccess(ctx, q, user, id); err != nil {
				return err
			}
		}
		query := `SELECT f.name,f.media_type,f.blob_key FROM guardian_test_submission_files f
			JOIN guardian_test_submissions s ON s.test_order_id=f.test_order_id AND s.guardian_id=f.guardian_id
			WHERE f.id=? AND f.test_order_id=? AND f.linked=1`
		args := []any{fileID, id}
		if user.Portal == "guardian" {
			query += " AND f.guardian_id=?"
			args = append(args, user.ID)
		}
		err := q.QueryRowContext(ctx, query, args...).Scan(&name, &media, &blob)
		if errors.Is(err, sql.ErrNoRows) {
			return core.E("not_found", 404)
		}
		return err
	}
	if err := authorize(a.Engine.DB); err != nil {
		core.Fail(w, r, err)
		return
	}
	ctx = core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error { return authorize(tx) })
	if err := a.Engine.AuditAccess(ctx, user, nil, nil, "data.download", "guardian-test-file:"+fileID); err != nil {
		core.Fail(w, r, err)
		return
	}
	content, err := a.Vault.Get(blob)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", media)
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Write(content)
}
