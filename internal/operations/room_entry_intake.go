package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/misktech/praxisrx/internal/core"
)

// The current policy changes admission eligibility, never the visit's saved requirements.
func roomEntryMeasurementsOptional(ctx context.Context, q queryer) (bool, error) {
	var raw string
	if err := q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='vitals'`).Scan(&raw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		return false, err
	}
	var settings struct {
		Allow bool `json:"allowRoomEntryWithoutMeasurements"`
	}
	if json.Unmarshal([]byte(raw), &settings) != nil {
		return false, core.E("invalid_vitals", 409)
	}
	return settings.Allow, nil
}

func intakeRequirementsMet(keys []string, values map[string]Measurement, complaint string, measurementsOptional bool) bool {
	for _, key := range keys {
		if key == "chiefComplaint" {
			if !req(complaint) {
				return false
			}
		} else if _, ok := values[key]; !ok && !measurementsOptional {
			return false
		}
	}
	return true
}
