package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

type intakeField struct {
	Key      string `json:"key"`
	NameAr   string `json:"nameAr"`
	NameEn   string `json:"nameEn"`
	Unit     string `json:"unit"`
	Required bool   `json:"required"`
}

func intakeFields(ctx context.Context, q queryer) ([]intakeField, error) {
	var raw string
	if err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='vitals'").Scan(&raw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("vitals_not_configured", 409)
		}
		return nil, err
	}
	var settings struct {
		Fields []intakeField `json:"fields"`
	}
	if json.Unmarshal([]byte(raw), &settings) != nil || len(settings.Fields) == 0 {
		return nil, core.E("invalid_vitals", 409)
	}
	return settings.Fields, nil
}

func (s *Service) intakeSettings(w http.ResponseWriter, r *http.Request) {
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	fields, err := intakeFields(r.Context(), tx)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	schedule, err := schedule(r.Context(), tx)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	types := make([]map[string]any, 0, len(schedule.VisitTypes))
	for _, kind := range schedule.VisitTypes {
		types = append(types, map[string]any{"id": kind.ID, "requiredFields": append([]string{}, kind.RequiredFields...)})
	}
	core.Reply(w, 200, map[string]any{"fields": fields, "visitTypes": types})
}
