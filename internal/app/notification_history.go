package app

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func (a *App) processNotificationHistory(ctx context.Context) error {
	rows, err := a.Engine.DB.QueryContext(ctx, `SELECT u.id,u.name,u.portal,u.permissions,COALESCE(w.workspace_role,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.active=1 AND u.must_change=0 ORDER BY u.id`)
	if err != nil {
		return err
	}
	users := []core.Actor{}
	for rows.Next() {
		var u core.Actor
		var raw string
		if err = rows.Scan(&u.ID, &u.Name, &u.Portal, &raw, &u.WorkspaceRole); err != nil {
			break
		}
		if err = json.Unmarshal([]byte(raw), &u.Permissions); err != nil {
			break
		}
		users = append(users, u)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return err
	}
	for _, u := range users {
		if err = core.ApplyApplicationAccess(ctx, a.Engine.DB, &u); err != nil {
			return err
		}
		if _, err = a.processNotifications(ctx, u); err != nil {
			return err
		}
	}
	return nil
}
func notificationHistoryTime(value string, end bool) (string, error) {
	if value == "" {
		return "", nil
	}
	instant, err := time.Parse(time.RFC3339, value)
	if err != nil {
		loc, e := time.LoadLocation("Africa/Cairo")
		if e != nil {
			return "", e
		}
		instant, err = time.ParseInLocation("2006-01-02", value, loc)
		if err == nil && end {
			instant = instant.AddDate(0, 0, 1)
		}
	}
	if err != nil {
		return "", core.E("invalid_input", 400)
	}
	return core.Time(instant), nil
}
func (a *App) notificationHistory(w http.ResponseWriter, r *http.Request) {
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
	from, err := notificationHistoryTime(q.Get("from"), false)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	to, err := notificationHistoryTime(q.Get("to"), true)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if q.Get("action") != "" && !notifications.KnownEvent(q.Get("action")) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if q.Get("decision") != "" && q.Get("decision") != "delivered" && q.Get("decision") != "suppressed" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if q.Get("read") != "" && q.Get("read") != "read" && q.Get("read") != "unread" || q.Get("presentation") != "" && q.Get("presentation") != "quiet" && q.Get("presentation") != "muted" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if err = a.processNotificationHistory(r.Context()); err != nil {
		core.Fail(w, r, err)
		return
	}
	query := `SELECT d.user_id,d.event_id,d.seq,o.action,u.name,o.created_at,d.decision,d.reason_ar,d.reason_en,d.policy_version,d.presentation_status,d.bell,EXISTS(SELECT 1 FROM notification_reads nr WHERE nr.user_id=d.user_id AND nr.event_id=d.event_id) FROM notification_decisions d JOIN outbox o ON o.id=d.event_id JOIN users u ON u.id=d.user_id WHERE 1=1`
	args := []any{}
	if before := q.Get("before"); before != "" {
		parts := strings.SplitN(before, ":", 2)
		seq, e := strconv.ParseInt(parts[0], 10, 64)
		if e != nil || seq < 1 || len(parts) != 2 {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		query += ` AND (d.seq<? OR (d.seq=? AND d.user_id<?))`
		args = append(args, seq, seq, parts[1])
	}
	for _, filter := range []struct{ key, column string }{{"action", "o.action"}, {"recipientId", "d.user_id"}, {"decision", "d.decision"}} {
		if value := q.Get(filter.key); value != "" {
			query += " AND " + filter.column + "=?"
			args = append(args, value)
		}
	}
	if status := q.Get("presentation"); status != "" {
		query += ` AND d.presentation_status=?`
		args = append(args, status)
	}
	if status := q.Get("read"); status != "" {
		query += ` AND d.bell=1 AND `
		if status == "unread" {
			query += `NOT `
		}
		query += `EXISTS(SELECT 1 FROM notification_reads nr WHERE nr.user_id=d.user_id AND nr.event_id=d.event_id)`
	}
	if from != "" {
		query += ` AND julianday(o.created_at)>=julianday(?)`
		args = append(args, from)
	}
	if to != "" {
		// A date's next Cairo midnight is exclusive. Explicit timestamps retain
		// an inclusive endpoint. Parse dates in SQL to compare fractional stamps.
		if len(q.Get("to")) == 10 {
			query += ` AND julianday(o.created_at)<julianday(?)`
		} else {
			query += ` AND julianday(o.created_at)<=julianday(?)`
		}
		args = append(args, to)
	}
	query += ` ORDER BY d.seq DESC,d.user_id DESC LIMIT ?`
	args = append(args, limit+1)
	rows, err := a.Engine.DB.QueryContext(r.Context(), query, args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	cursors := []string{}
	for rows.Next() {
		var userID, id, action, name, created, decision, ar, en, presentationStatus string
		var seq, version int64
		var read, bell bool
		if err = rows.Scan(&userID, &id, &seq, &action, &name, &created, &decision, &ar, &en, &version, &presentationStatus, &bell, &read); err != nil {
			break
		}
		label := notifications.EventFor(action)
		items = append(items, map[string]any{"id": id + ":" + userID, "eventId": id, "action": action, "titleAr": label.TitleAr, "titleEn": label.TitleEn, "recipientName": name, "createdAt": created, "decision": decision, "reasonAr": ar, "reasonEn": en, "bell": bell, "read": bell && read, "policyVersion": version, "presentationStatus": presentationStatus})
		cursors = append(cursors, strconv.FormatInt(seq, 10)+":"+userID)
	}
	if err == nil {
		err = rows.Err()
	}
	more := len(items) > limit
	next := ""
	if more {
		items = items[:limit]
		next = cursors[limit-1]
	}
	core.Handle(w, r, map[string]any{"items": items, "hasMore": more, "nextBefore": next}, err)
}
