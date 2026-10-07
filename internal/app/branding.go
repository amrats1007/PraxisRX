package app

import (
	"bytes"
	"crypto/subtle"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func (a *App) setupLogo(w http.ResponseWriter, r *http.Request) {
	var n int
	if err := a.Engine.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM users WHERE portal='staff'").Scan(&n); err != nil {
		core.Fail(w, r, err)
		return
	}
	if n != 0 {
		core.Fail(w, r, core.E("setup_completed", 409))
		return
	}
	if !a.Config.Development {
		token, err := os.ReadFile(filepath.Join(a.Config.EffectiveStateDir(), "bootstrap.token"))
		if err != nil || subtle.ConstantTimeCompare([]byte(strings.TrimSpace(string(token))), []byte(r.Header.Get("X-Setup-Token"))) != 1 {
			core.Fail(w, r, core.E("forbidden", 403))
			return
		}
	}
	user := core.Actor{ID: "installation", Portal: "staff", Permissions: []string{"settings.manage"}}
	a.logo(w, r.WithContext(core.WithActor(r.Context(), user)))
}
func (a *App) logo(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, (2<<20)+(64<<10))
	if err := r.ParseMultipartForm((2 << 20) + (64 << 10)); err != nil {
		core.Fail(w, r, core.E("attachment_size", 400))
		return
	}
	defer r.MultipartForm.RemoveAll()
	f, _, err := r.FormFile("file")
	if err != nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	defer f.Close()
	content, err := io.ReadAll(io.LimitReader(f, (2<<20)+1))
	if err != nil || len(content) == 0 || len(content) > 2<<20 {
		core.Fail(w, r, core.E("logo_size", 400))
		return
	}
	media := http.DetectContentType(content)
	if media != "image/jpeg" && media != "image/png" && media != "image/webp" {
		core.Fail(w, r, core.E("invalid_image", 400))
		return
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(content))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || int64(cfg.Width)*int64(cfg.Height) > 4000000 {
		core.Fail(w, r, core.E("invalid_image", 400))
		return
	}
	im, _, err := image.Decode(bytes.NewReader(content))
	if err != nil {
		core.Fail(w, r, core.E("invalid_image", 400))
		return
	}
	var b bytes.Buffer
	if media == "image/jpeg" {
		err = jpeg.Encode(&b, im, &jpeg.Options{Quality: 95})
	} else {
		media = "image/png"
		err = png.Encode(&b, im)
	}
	if err != nil {
		core.Fail(w, r, core.E("invalid_image", 400))
		return
	}
	if b.Len() > 2<<20 {
		core.Fail(w, r, core.E("logo_size", 400))
		return
	}
	content = b.Bytes()
	hash := ContentHash(content)
	actor := core.ActorFrom(r.Context())
	result, err := a.Engine.Command(r.Context(), actor, core.Key(r), "branding.upload", "clinic", map[string]string{"hash": hash, "mediaType": media}, func(tx *sql.Tx) (any, error) {
		if actor.ID == "installation" {
			var n int
			if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM users WHERE portal='staff'").Scan(&n); err != nil {
				return nil, err
			}
			if n != 0 {
				return nil, core.E("setup_completed", 409)
			}
		}
		key, err := a.Vault.Put(content)
		if err != nil {
			return nil, err
		}
		id := core.ID()
		_, err = tx.ExecContext(r.Context(), "INSERT INTO public_assets(id,kind,media_type,blob_key,hash,actor_id,created_at) VALUES(?,'logo',?,?,?,?,?)", id, media, key, hash, actor.ID, core.Time(a.Engine.Now()))
		return map[string]string{"id": id, "url": "/api/v1/public/branding/" + id}, err
	})
	core.Handle(w, r, result, err)
}
func (a *App) publicLogo(w http.ResponseWriter, r *http.Request) {
	var key, media, hash string
	if err := a.Engine.DB.QueryRowContext(r.Context(), "SELECT blob_key,media_type,hash FROM public_assets WHERE id=? AND kind='logo'", r.PathValue("id")).Scan(&key, &media, &hash); err != nil {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	b, err := a.Vault.Get(key)
	if err != nil || ContentHash(b) != hash {
		core.Fail(w, r, core.E("artifact_integrity_failure", 500))
		return
	}
	w.Header().Set("ETag", `"`+hash+`"`)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("Content-Type", media)
	if r.Header.Get("If-None-Match") == `"`+hash+`"` {
		w.WriteHeader(304)
		return
	}
	w.Write(b)
}
