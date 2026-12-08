package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func (a *App) ensureNotificationPolicy(ctx context.Context) error {
	// New installations start with the five "All event types" overrides off.
	// Keep the general defaults available for later opt-in and never replace a
	// clinic's saved policy when initialization runs again.
	policy := notifications.DefaultPolicy()
	off := false
	policy.Rules = []notifications.Rule{{
		ID: "default-all-event-types", Scope: "all", Recipient: "everyone",
		Enabled: &off, Bell: &off, Popup: &off, Sound: &off, IncludeOwn: &off,
	}}
	// The INSERT serializes with business commands, making the legacy boundary
	// durable even when no recipient opens their bell until much later.
	_, err := a.Engine.Exec(ctx, `INSERT OR IGNORE INTO notification_policy_versions(version,from_seq,policy,created_at) SELECT 1,COALESCE(MAX(seq),0)+1,?,? FROM outbox`, core.JSON(policy), core.Time(a.Engine.Now()))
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
	a.mux.Handle("GET /api/v1/staff/notification-settings/recipients", mw("", a.notificationRecipients))
	a.mux.Handle("POST /api/v1/staff/notification-settings/preview", mw("", a.previewNotification))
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
	rows, err := a.Engine.DB.QueryContext(ctx, `SELECT id,name_ar,name_en FROM access_roles ORDER BY name_ar,id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	roles := []map[string]string{}
	existingRoles := map[string]bool{}
	for rows.Next() {
		var id, ar, en string
		if err = rows.Scan(&id, &ar, &en); err != nil {
			return nil, err
		}
		existingRoles[id] = true
		roles = append(roles, map[string]string{"id": id, "nameAr": ar, "nameEn": en})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	// Project only current rule selectors. Stored versions remain immutable for
	// historical delivery decisions; retired targets and deleted access roles
	// (which no account can hold any longer) must not block a new save.
	rules := make([]notifications.Rule, 0, len(p.Rules))
	for _, rule := range p.Rules {
		if rule.Scope == "event" && !notifications.KnownEvent(rule.Target) || rule.Scope == "category" && !notifications.KnownCategory(rule.Target) || rule.Recipient == "accessRole" && !existingRoles[rule.RecipientID] {
			continue
		}
		rules = append(rules, rule)
	}
	p.Rules = rules
	return map[string]any{"version": version, "policy": p, "catalog": notifications.Catalog(), "categories": notifications.Categories(), "roles": roles, "serverNow": core.Time(a.Engine.Now())}, nil
}
func (a *App) notificationSettings(w http.ResponseWriter, r *http.Request) {
	if err := notificationAdministration(r, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	v, err := a.notificationSettingsData(r.Context())
	core.Handle(w, r, v, err)
}
// validateNotificationPolicy names the mistakes an administrator can correct;
// any other malformed policy stays a generic invalid input.
func validateNotificationPolicy(p notifications.Policy) error {
	if p.Quiet.Enabled && p.Quiet.Start == p.Quiet.End {
		return core.E("notification_quiet_hours_invalid", 400)
	}
	if p.Presentation.DurationSeconds < 3 || p.Presentation.DurationSeconds > 30 {
		return core.E("notification_duration_invalid", 400)
	}
	if notifications.Validate(p) != nil {
		return core.E("invalid_input", 400)
	}
	return nil
}
func validateNotificationRecipients(ctx context.Context, q core.AccessQueryer, p notifications.Policy) error {
	if err := validateNotificationPolicy(p); err != nil {
		return err
	}
	for _, rule := range p.Rules {
		var query string
		switch rule.Recipient {
		case "accessRole":
			query = `SELECT EXISTS(SELECT 1 FROM access_roles WHERE id=?)`
		case "account":
			query = `SELECT EXISTS(SELECT 1 FROM users WHERE id=?)`
		default:
			continue
		}
		var exists bool
		if err := q.QueryRowContext(ctx, query, rule.RecipientID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return core.E("notification_recipient_unavailable", 400)
		}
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
	_, err := a.Engine.Command(r.Context(), core.ActorFrom(r.Context()), core.Key(r), "notification.policy.update", "notifications", b, func(tx *sql.Tx) (any, error) {
		if err := validateNotificationRecipients(r.Context(), tx, b.Policy); err != nil {
			return nil, err
		}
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

type notificationRecipient struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Username      string `json:"username"`
	Portal        string `json:"portal"`
	WorkspaceRole string `json:"workspaceRole,omitempty"`
	AccessRoleID  string `json:"accessRoleId,omitempty"`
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
func (a *App) notificationRecipients(w http.ResponseWriter, r *http.Request) {
	if err := notificationAdministration(r, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	q := r.URL.Query()
	limit, err := notificationLimit(q.Get("limit"), 30, 100)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	offset := 0
	if q.Get("offset") != "" {
		offset, err = strconv.Atoi(q.Get("offset"))
	}
	if err != nil || offset < 0 || len(q.Get("search")) > 200 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	query := `SELECT u.id,u.name,u.username,u.portal,COALESCE(w.workspace_role,''),COALESCE(ac.role_id,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id LEFT JOIN account_application_access ac ON ac.user_id=u.id WHERE (u.name LIKE ? ESCAPE '\' OR u.username LIKE ? ESCAPE '\')`
	escape := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	search := "%" + escape.Replace(q.Get("search")) + "%"
	args := []any{search, search}
	if q.Get("ids") != "" {
		ids := strings.Split(q.Get("ids"), ",")
		if len(ids) > 100 {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		query += ` AND u.id IN (` + strings.TrimRight(strings.Repeat("?,", len(ids)), ",") + `)`
		for _, id := range ids {
			args = append(args, id)
		}
	}
	query += ` ORDER BY u.name,u.id LIMIT ? OFFSET ?`
	args = append(args, limit+1, offset)
	rows, err := a.Engine.DB.QueryContext(r.Context(), query, args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []notificationRecipient{}
	for rows.Next() {
		var v notificationRecipient
		if err = rows.Scan(&v.ID, &v.Name, &v.Username, &v.Portal, &v.WorkspaceRole, &v.AccessRoleID); err != nil {
			break
		}
		items = append(items, v)
	}
	if err == nil {
		err = rows.Err()
	}
	hasMore := len(items) > limit
	if hasMore {
		items = items[:limit]
	}
	core.Handle(w, r, map[string]any{"items": items, "hasMore": hasMore}, err)
}
func (a *App) notificationRecipientByID(ctx context.Context, id string) (notifications.Recipient, error) {
	var v notifications.Recipient
	err := a.Engine.DB.QueryRowContext(ctx, `SELECT u.id,u.portal,COALESCE(w.workspace_role,''),COALESCE(ac.role_id,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id LEFT JOIN account_application_access ac ON ac.user_id=u.id WHERE u.id=?`, id).Scan(&v.ID, &v.Portal, &v.WorkspaceRole, &v.AccessRoleID)
	if errors.Is(err, sql.ErrNoRows) {
		err = core.E("not_found", 404)
	}
	return v, err
}
func (a *App) previewNotification(w http.ResponseWriter, r *http.Request) {
	if err := notificationAdministration(r, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	var b struct {
		Policy      notifications.Policy `json:"policy"`
		Action      string               `json:"action"`
		RecipientID string               `json:"recipientId"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !notifications.KnownEvent(b.Action) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if err := validateNotificationRecipients(r.Context(), a.Engine.DB, b.Policy); err != nil {
		core.Fail(w, r, err)
		return
	}
	user, err := a.notificationRecipientByID(r.Context(), b.RecipientID)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	now := a.Engine.Now()
	result := notifications.Evaluate(b.Policy, b.Action, user, false, now)
	result.ReasonAr += "؛ معاينة للسياسة فقط، ولا تثبت صلاحية الاطلاع على حدث فعلي"
	result.ReasonEn += "; policy simulation only, not authorization to see an actual event"
	core.Reply(w, 200, map[string]any{"delivery": result.Delivery, "reasonAr": result.ReasonAr, "reasonEn": result.ReasonEn, "serverNow": core.Time(now)})
}
