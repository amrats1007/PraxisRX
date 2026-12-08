package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func (a *App) ensureNotificationPolicy(ctx context.Context) error {
	// New installations start with every curated kind on. Initialization never
	// replaces a clinic's saved policy when it runs again.
	// The INSERT serializes with business commands, making the legacy boundary
	// durable even when no recipient opens their bell until much later.
	_, err := a.Engine.Exec(ctx, `INSERT OR IGNORE INTO notification_policy_versions(version,from_seq,policy,created_at) SELECT 1,COALESCE(MAX(seq),0)+1,?,? FROM outbox`, core.JSON(notifications.DefaultPolicy()), core.Time(a.Engine.Now()))
	if err != nil {
		return err
	}
	_, err = a.Engine.Exec(ctx, `INSERT OR IGNORE INTO settings(key,value,version,updated_at) SELECT 'notifications',policy,version,created_at FROM notification_policy_versions ORDER BY version DESC LIMIT 1`)
	return err
}
func (a *App) registerNotificationSettings() {
	mw := a.Auth.Middleware
	a.mux.Handle("GET /api/v1/staff/notification-settings", mw("", a.notificationSettings))
	a.mux.Handle("PUT /api/v1/staff/notification-settings", mw("settings.manage", a.saveNotificationSettings))
	a.mux.Handle("GET /api/v1/staff/notification-settings/history", mw("", a.notificationHistory))
}
func notificationAdministration(r *http.Request, minimum int) error {
	u := core.ActorFrom(r.Context())
	if u.Portal != "staff" {
		return core.E("forbidden", 403)
	}
	return core.RequireApplicationLevel(u, "notifications", minimum)
}
func (a *App) currentNotificationPolicy(ctx context.Context) (int64, notifications.Policy, error) {
	var version int64
	var raw string
	var p notifications.Policy
	err := a.Engine.DB.QueryRowContext(ctx, `SELECT version,policy FROM notification_policy_versions ORDER BY version DESC LIMIT 1`).Scan(&version, &raw)
	if err == nil {
		err = json.Unmarshal([]byte(raw), &p)
	}
	return version, p, err
}
func (a *App) notificationSettingsData(ctx context.Context) (map[string]any, error) {
	version, p, err := a.currentNotificationPolicy(ctx)
	if err != nil {
		return nil, err
	}
	return map[string]any{"version": version, "policy": notifications.Normalize(p), "kinds": notifications.Kinds(), "serverNow": core.Time(a.Engine.Now())}, nil
}
func (a *App) notificationSettings(w http.ResponseWriter, r *http.Request) {
	if err := notificationAdministration(r, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	v, err := a.notificationSettingsData(r.Context())
	core.Handle(w, r, v, err)
}

// validateNotificationPolicy names the mistake an administrator can correct;
// any other malformed policy stays a generic invalid input.
func validateNotificationPolicy(p notifications.Policy) error {
	if err := notifications.Validate(p); err != nil {
		if errors.Is(err, notifications.ErrQuietHours) {
			return core.E("notification_quiet_hours_invalid", 400)
		}
		return core.E("invalid_input", 400)
	}
	return nil
}
func (a *App) saveNotificationSettings(w http.ResponseWriter, r *http.Request) {
	if err := notificationAdministration(r, 3); err != nil {
		core.Fail(w, r, err)
		return
	}
	var b struct {
		Version int64                `json:"version"`
		Policy  notifications.Policy `json:"policy"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if b.Version < 1 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if err := validateNotificationPolicy(b.Policy); err != nil {
		core.Fail(w, r, err)
		return
	}
	b.Policy = notifications.Normalize(b.Policy)
	_, err := a.Engine.Command(r.Context(), core.ActorFrom(r.Context()), core.Key(r), "notification.policy.update", "notifications", b, func(tx *sql.Tx) (any, error) {
		var current int64
		if err := tx.QueryRowContext(r.Context(), `SELECT MAX(version) FROM notification_policy_versions`).Scan(&current); err != nil {
			return nil, err
		}
		if current != b.Version {
			return nil, core.E("conflict", 409)
		}
		stamp := core.Time(a.Engine.Now())
		raw := core.JSON(b.Policy)
		if _, err := tx.ExecContext(r.Context(), `INSERT INTO notification_policy_versions(version,from_seq,policy,created_at) SELECT ?,COALESCE(MAX(seq),0)+1,?,? FROM outbox`, current+1, raw, stamp); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(r.Context(), `UPDATE settings SET value=?,version=?,updated_at=? WHERE key='notifications'`, raw, current+1, stamp); err != nil {
			return nil, err
		}
		return map[string]any{"version": current + 1}, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	result, err := a.notificationSettingsData(r.Context())
	core.Handle(w, r, result, err)
}

func notificationLimit(raw string, fallback, max int) (int, error) {
	if raw == "" {
		return fallback, nil
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < 1 || v > max {
		return 0, core.E("invalid_input", 400)
	}
	return v, nil
}
