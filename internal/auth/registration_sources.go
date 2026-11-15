package auth

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func (s *Service) registrationSources(w http.ResponseWriter, r *http.Request) {
	var raw string
	var version int64
	var value any = config.DefaultRegistrationSources()
	err := s.e.DB.QueryRowContext(r.Context(), `SELECT value,version FROM settings WHERE key='registrationSources'`).Scan(&raw, &version)
	if err == nil {
		_, err = config.ParseRegistrationSources(json.RawMessage(raw))
		if err != nil {
			core.Fail(w, r, core.E("invalid_configuration", 409))
			return
		}
		value = json.RawMessage(raw)
	} else if !errors.Is(err, sql.ErrNoRows) {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]any{"value": value, "version": version})
}
