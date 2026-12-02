package auth

import (
	"bytes"
	"database/sql"
	"encoding/base64"
	"image"
	"image/jpeg"
	"image/png"
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Photos are kept with the account database, so they are included in its
// existing backup and restore lifecycle and require no public file URL.
func normalizeAccountAvatar(value string) (string, error) {
	if value == "" {
		return "", nil
	}
	invalid := core.E("account_photo_invalid", 400)
	if len(value) > 720000 {
		return "", invalid
	}
	prefix, encoded, ok := strings.Cut(value, ",")
	if !ok || (prefix != "data:image/png;base64" && prefix != "data:image/jpeg;base64") {
		return "", invalid
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(raw) == 0 || len(raw) > 512<<10 {
		return "", invalid
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 512 || cfg.Height > 512 {
		return "", invalid
	}
	if prefix != "data:image/"+format+";base64" {
		return "", invalid
	}
	im, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", invalid
	}
	var clean bytes.Buffer
	if format == "jpeg" {
		err = jpeg.Encode(&clean, im, &jpeg.Options{Quality: 90})
	} else {
		err = png.Encode(&clean, im)
	}
	if err != nil || clean.Len() > 512<<10 {
		return "", invalid
	}
	return prefix + "," + base64.StdEncoding.EncodeToString(clean.Bytes()), nil
}

func (s *Service) saveAccountAvatar(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Avatar *string `json:"avatar"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.Avatar == nil {
		core.Fail(w, r, core.E("account_photo_invalid", 400))
		return
	}
	avatar, err := normalizeAccountAvatar(*b.Avatar)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	action := "account.profile.update"
	if a.Portal == "guardian" {
		action = "profile.update"
	}
	result, err := s.e.Command(r.Context(), a, core.Key(r), action, a.ID, b, func(tx *sql.Tx) (any, error) {
		if avatar == "" {
			_, err = tx.ExecContext(r.Context(), "DELETE FROM account_photos WHERE user_id=?", a.ID)
		} else {
			_, err = tx.ExecContext(r.Context(), "INSERT INTO account_photos(user_id,avatar) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET avatar=excluded.avatar", a.ID, avatar)
		}
		if err == nil && a.Portal == "guardian" {
			_, err = tx.ExecContext(r.Context(), "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,'conversation.avatar.changed','messages',?)", core.ID(), a.ID, core.Time(s.e.CommandTime(tx)))
		}
		return map[string]any{"avatar": avatar}, err
	})
	core.Handle(w, r, result, err)
}
