package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// The public entry stays unavailable until administration explicitly enables it.
func GuardianPortalEnabled(ctx context.Context, q AccessQueryer) (bool, error) {
	var raw string
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='security'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var setting struct {
		Enabled bool `json:"guardianPortalEnabled"`
	}
	if err = json.Unmarshal([]byte(raw), &setting); err != nil {
		return false, err
	}
	return setting.Enabled, nil
}

func RequireGuardianPortal(ctx context.Context, q AccessQueryer) error {
	enabled, err := GuardianPortalEnabled(ctx, q)
	if err != nil {
		return err
	}
	if !enabled {
		return E("guardian_portal_disabled", 403)
	}
	return nil
}
