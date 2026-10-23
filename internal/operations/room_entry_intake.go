package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/misktech/praxisrx/internal/core"
)

type roomEntryIntakePolicy struct {
	AllowWithoutMeasurements bool `json:"allowRoomEntryWithoutMeasurements"`
	AllowWithoutComplaint    bool `json:"allowRoomEntryWithoutComplaint"`
}

// The current policy changes admission eligibility, never the visit's saved requirements.
func loadRoomEntryIntakePolicy(ctx context.Context, q queryer) (roomEntryIntakePolicy, error) {
	var policy roomEntryIntakePolicy
	var raw string
	if err := q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='vitals'`).Scan(&raw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return policy, nil
		}
		return policy, err
	}
	if json.Unmarshal([]byte(raw), &policy) != nil {
		return policy, core.E("invalid_vitals", 409)
	}
	return policy, nil
}

func intakeRequirementsMet(keys []string, values map[string]Measurement, complaint string, policy roomEntryIntakePolicy) bool {
	for _, key := range keys {
		if key == "chiefComplaint" {
			if !req(complaint) && !policy.AllowWithoutComplaint {
				return false
			}
		} else if _, ok := values[key]; !ok && !policy.AllowWithoutMeasurements {
			return false
		}
	}
	return true
}
