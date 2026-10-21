package auth

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

// growthStandards projects only chart configuration to clinical users. Reading
// a legacy installation uses defaults without creating or requiring settings.
func (s *Service) growthStandards(w http.ResponseWriter, r *http.Request) {
	var raw string
	var version int64
	err := s.e.DB.QueryRowContext(r.Context(), "SELECT value,version FROM settings WHERE key='growthStandards'").Scan(&raw, &version)
	value := config.DefaultGrowthStandards()
	if err == nil {
		value, err = config.ParseGrowthStandards(json.RawMessage(raw))
		if err != nil {
			core.Fail(w, r, core.E("invalid_configuration", 409))
			return
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]any{"value": value, "version": version})
}
