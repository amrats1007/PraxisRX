package auth

import (
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Display preferences are personal settings, so they are stored with the
// account instead of the browser and re-applied whenever the person signs in.
type accountPreferencesInput struct {
	Language *string `json:"language,omitempty"`
	Theme    *string `json:"theme,omitempty"`
}

func (b *accountPreferencesInput) normalize() error {
	if b.Language != nil {
		language := strings.TrimSpace(*b.Language)
		if language != "ar" && language != "en" {
			return core.E("invalid_input", 400)
		}
		*b.Language = language
	}
	if b.Theme != nil {
		theme := strings.TrimSpace(*b.Theme)
		if theme != "light" && theme != "dark" {
			return core.E("invalid_input", 400)
		}
		*b.Theme = theme
	}
	if b.Language == nil && b.Theme == nil {
		return core.E("invalid_input", 400)
	}
	return nil
}

func (s *Service) saveAccountPreferences(w http.ResponseWriter, r *http.Request) {
	var b accountPreferencesInput
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err := b.normalize(); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	var language, theme string
	if err := s.e.DB.QueryRowContext(r.Context(), "SELECT language,theme FROM users WHERE id=?", a.ID).Scan(&language, &theme); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.Language != nil {
		language = *b.Language
	}
	if b.Theme != nil {
		theme = *b.Theme
	}
	_, err := s.e.Exec(r.Context(), "UPDATE users SET language=?,theme=? WHERE id=?", language, theme, a.ID)
	core.Handle(w, r, map[string]any{"language": language, "theme": theme}, err)
}
