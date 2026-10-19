package documents

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/core"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
)

func (s *Service) uploadPaper(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !core.CanAny(actor, "printing.manage|printing.create") {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, (8<<20)+(64<<10))
	if r.ParseMultipartForm((8<<20)+(64<<10)) != nil {
		core.Fail(w, r, core.E("paper_image_size", 400))
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, _, e := r.FormFile("file")
	if e != nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	defer file.Close()
	content, e := io.ReadAll(io.LimitReader(file, (8<<20)+1))
	media := http.DetectContentType(content)
	if e != nil || len(content) == 0 || len(content) > 8<<20 || (media != "image/png" && media != "image/jpeg") {
		core.Fail(w, r, core.E("paper_image_invalid", 400))
		return
	}
	cfg, _, e := image.DecodeConfig(bytes.NewReader(content))
	if e != nil || cfg.Width < 1 || cfg.Height < 1 || int64(cfg.Width)*int64(cfg.Height) > 16000000 {
		core.Fail(w, r, core.E("paper_image_invalid", 400))
		return
	}
	if _, _, e = image.Decode(bytes.NewReader(content)); e != nil {
		core.Fail(w, r, core.E("paper_image_invalid", 400))
		return
	}
	digest := sha256.Sum256(content)
	hash := hex.EncodeToString(digest[:])
	result, e := s.e.Command(r.Context(), actor, core.Key(r), "print_paper.upload", "", map[string]string{"hash": hash}, func(tx *sql.Tx) (any, error) {
		if s.v == nil {
			return nil, core.E("vault_unavailable", 503)
		}
		key, e := s.v.Put(content)
		if e != nil {
			return nil, e
		}
		id := core.ID()
		_, e = tx.ExecContext(r.Context(), "INSERT INTO print_paper_assets(id,media_type,blob_key,hash,actor_id,created_at) VALUES(?,?,?,?,?,?)", id, media, key, hash, actor.ID, core.Time(s.e.Now()))
		return map[string]any{"id": id, "mediaType": media, "width": cfg.Width, "height": cfg.Height}, e
	})
	core.Handle(w, r, result, e)
}
func (s *Service) paperAsset(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !(core.CanAny(actor, "printing.manage|printing.create|printing.read") || actor.Can("records.print")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	var key, media, hash string
	if e := s.e.DB.QueryRowContext(r.Context(), "SELECT blob_key,media_type,hash FROM print_paper_assets WHERE id=?", r.PathValue("id")).Scan(&key, &media, &hash); e != nil {
		core.Fail(w, r, docError(e))
		return
	}
	if s.v == nil {
		core.Fail(w, r, core.E("vault_unavailable", 503))
		return
	}
	content, e := s.v.Get(key)
	digest := sha256.Sum256(content)
	if e != nil || hex.EncodeToString(digest[:]) != hash {
		core.Fail(w, r, core.E("artifact_integrity_failure", 500))
		return
	}
	binary(w, media, "paper-reference", content)
}
func validatePaperReference(q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, ctx context.Context, id string) error {
	if id == "" {
		return nil
	}
	if _, e := uuid.Parse(id); e != nil {
		return core.E("invalid_layout", 400)
	}
	var found string
	if e := q.QueryRowContext(ctx, "SELECT id FROM print_paper_assets WHERE id=?", id).Scan(&found); e != nil {
		return core.E("invalid_layout", 400)
	}
	return nil
}
