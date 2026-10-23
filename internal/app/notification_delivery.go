package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

type notificationVersion struct {
	Version int64
	From    int64
	Policy  notifications.Policy
}
type notificationSource struct {
	Event
	Actor string
}
type notificationItem struct {
	Event
	TitleAr       string                 `json:"titleAr"`
	TitleEn       string                 `json:"titleEn"`
	Delivery      notifications.Channels `json:"delivery"`
	PolicyVersion int64                  `json:"policyVersion"`
}

func (a *App) notificationVersions(ctx context.Context) ([]notificationVersion, error) {
	rows, err := a.Engine.DB.QueryContext(ctx, `SELECT version,from_seq,policy FROM notification_policy_versions ORDER BY version`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []notificationVersion{}
	for rows.Next() {
		var v notificationVersion
		var raw string
		if err = rows.Scan(&v.Version, &v.From, &raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal([]byte(raw), &v.Policy); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// processNotifications is a replayable, per-account outbox consumer. Reads close
// before privacy projection (which may query SQL), including with one DB connection.
// Cursor writes follow idempotent decision writes, so interruption only replays.
func (a *App) processNotifications(ctx context.Context, user core.Actor) (int64, error) {
	a.notificationMu.Lock()
	defer a.notificationMu.Unlock()
	versions, err := a.notificationVersions(ctx)
	if err != nil {
		return 0, err
	}
	if len(versions) == 0 {
		return 0, core.E("internal", 500)
	}
	baseline := versions[0].From - 1
	start := baseline - 200
	if start < 0 {
		start = 0
	}
	if _, err = a.Engine.Exec(ctx, `INSERT OR IGNORE INTO notification_cursors(user_id,seq) VALUES(?,?)`, user.ID, start); err != nil {
		return 0, err
	}
	var cursor, high int64
	if err = a.Engine.DB.QueryRowContext(ctx, `SELECT seq FROM notification_cursors WHERE user_id=?`, user.ID).Scan(&cursor); err != nil {
		return 0, err
	}
	if err = a.Engine.DB.QueryRowContext(ctx, `SELECT COALESCE(MAX(seq),0) FROM outbox`).Scan(&high); err != nil {
		return 0, err
	}
	// Read versions after the high watermark. Every policy and its activation
	// event commit together, so this contains all versions required below high.
	versions, err = a.notificationVersions(ctx)
	if err != nil {
		return cursor, err
	}
	recipient, err := a.notificationRecipientByID(ctx, user.ID)
	if err != nil {
		return 0, err
	}
	for cursor < high {
		rows, err := a.Engine.DB.QueryContext(ctx, `SELECT seq,id,actor_id,action,resource,created_at FROM outbox WHERE seq>? AND seq<=? ORDER BY seq LIMIT 300`, cursor, high)
		if err != nil {
			return cursor, err
		}
		batch := []notificationSource{}
		for rows.Next() {
			var v notificationSource
			if err = rows.Scan(&v.Seq, &v.ID, &v.Actor, &v.Action, &v.Resource, &v.CreatedAt); err != nil {
				break
			}
			batch = append(batch, v)
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			return cursor, err
		}
		if len(batch) == 0 {
			break
		}
		for _, source := range batch {
			version := versions[0]
			for _, v := range versions {
				if v.From <= source.Seq {
					version = v
				}
			}
			_, visible, e := a.projectEvent(ctx, user, source.Actor, source.Event)
			if e != nil {
				return cursor, e
			}
			instant, e := time.Parse(time.RFC3339Nano, source.CreatedAt)
			if e != nil {
				instant = a.Engine.Now()
			}
			result := notifications.Evaluate(version.Policy, source.Action, recipient, source.Actor == user.ID, instant)
			legacy := source.Seq <= baseline
			if legacy {
				result = notifications.Result{Delivery: notifications.Channels{Bell: visible}, ReasonAr: "السجل السابق للإشعارات؛ دون تنبيه مرئي أو صوت", ReasonEn: "Legacy notification history; no popup or sound"}
			}
			if !visible {
				result = notifications.Result{ReasonAr: "غير متاح للمستلم حسب صلاحيات الحدث", ReasonEn: "Event is not available under recipient access"}
			}
			decision := "suppressed"
			if result.Delivery.Any() {
				decision = "delivered"
			}
			presentationStatus := "normal"
			if result.Quiet {
				presentationStatus = "quiet"
			}
			if result.Muted {
				presentationStatus = "muted"
			}
			if _, e = a.Engine.Exec(ctx, `INSERT OR IGNORE INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en,legacy,presentation_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, user.ID, source.ID, source.Seq, version.Version, result.Delivery.Bell, result.Delivery.Popup, result.Delivery.Sound, decision, result.ReasonAr, result.ReasonEn, legacy, presentationStatus); e != nil {
				return cursor, e
			}
			cursor = source.Seq
		}
		if _, err = a.Engine.Exec(ctx, `UPDATE notification_cursors SET seq=MAX(seq,?) WHERE user_id=?`, cursor, user.ID); err != nil {
			return cursor, err
		}
	}
	return cursor, nil
}

type notificationStored struct {
	notificationSource
	Delivery      notifications.Channels
	PolicyVersion int64
	Legacy        bool
}

func (a *App) notificationStoredRows(ctx context.Context, userID string, bellOnly bool, before int64) ([]notificationStored, error) {
	query := `SELECT o.seq,o.id,o.actor_id,o.action,o.resource,o.created_at,d.bell,d.popup,d.sound,d.policy_version,d.legacy,EXISTS(SELECT 1 FROM notification_reads r WHERE r.user_id=d.user_id AND r.event_id=d.event_id) FROM notification_decisions d JOIN outbox o ON o.id=d.event_id WHERE d.user_id=? AND d.decision='delivered'`
	args := []any{userID}
	if bellOnly {
		query += ` AND d.bell=1`
	}
	if before > 0 {
		query += ` AND d.seq<?`
		args = append(args, before)
	}
	rows, err := a.Engine.DB.QueryContext(ctx, query+` ORDER BY d.seq DESC LIMIT 300`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []notificationStored{}
	for rows.Next() {
		var v notificationStored
		if err = rows.Scan(&v.Seq, &v.ID, &v.Actor, &v.Action, &v.Resource, &v.CreatedAt, &v.Delivery.Bell, &v.Delivery.Popup, &v.Delivery.Sound, &v.PolicyVersion, &v.Legacy, &v.Read); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (a *App) notificationFeed(w http.ResponseWriter, r *http.Request) {
	channel := r.URL.Query().Get("channel")
	if channel != "" && channel != "bell" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	user := core.ActorFrom(r.Context())
	cursor, err := a.processNotifications(r.Context(), user)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	limit, err := notificationLimit(r.URL.Query().Get("limit"), 40, 100)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	before := int64(0)
	if r.URL.Query().Get("before") != "" {
		before, err = strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	}
	if err != nil || before < 0 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	items := []notificationItem{}
	unread := 0
	hasMore := false
	var scanBefore int64
	for {
		stored, e := a.notificationStoredRows(r.Context(), user.ID, channel == "bell", scanBefore)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		if len(stored) == 0 {
			break
		}
		for _, v := range stored {
			scanBefore = v.Seq
			projected, visible, e := a.projectEvent(r.Context(), user, v.Actor, v.Event)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			if !visible {
				continue
			}
			if v.Delivery.Bell && !v.Read {
				unread++
			}
			if before > 0 && v.Seq >= before {
				continue
			}
			if len(items) >= limit {
				hasMore = true
				continue
			}
			label := notifications.EventFor(projected.Action)
			items = append(items, notificationItem{Event: projected, TitleAr: label.TitleAr, TitleEn: label.TitleEn, Delivery: v.Delivery, PolicyVersion: v.PolicyVersion})
		}
	}
	if r.URL.RawQuery == "" {
		core.Reply(w, 200, items)
		return
	}
	var next string
	if hasMore && len(items) > 0 {
		next = strconv.FormatInt(items[len(items)-1].Seq, 10)
	}
	_, policy, err := a.currentNotificationPolicy(r.Context())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	now := a.Engine.Now()
	core.Reply(w, 200, map[string]any{"items": items, "hasMore": hasMore, "nextBefore": next, "unread": unread, "latestSeq": cursor, "serverNow": core.Time(now), "presentation": map[string]any{"durationSeconds": policy.Presentation.DurationSeconds, "volume": policy.Presentation.Volume, "quiet": notifications.QuietAt(policy, now), "muted": notifications.MutedAt(policy, now)}})
}
func (a *App) authorizedNotification(ctx context.Context, user core.Actor, id string) (notificationStored, error) {
	if _, err := a.processNotifications(ctx, user); err != nil {
		return notificationStored{}, err
	}
	var v notificationStored
	err := a.Engine.DB.QueryRowContext(ctx, `SELECT o.seq,o.id,o.actor_id,o.action,o.resource,o.created_at,d.bell,d.popup,d.sound,d.policy_version,d.legacy FROM notification_decisions d JOIN outbox o ON o.id=d.event_id WHERE d.user_id=? AND d.event_id=? AND d.decision='delivered'`, user.ID, id).Scan(&v.Seq, &v.ID, &v.Actor, &v.Action, &v.Resource, &v.CreatedAt, &v.Delivery.Bell, &v.Delivery.Popup, &v.Delivery.Sound, &v.PolicyVersion, &v.Legacy)
	if errors.Is(err, sql.ErrNoRows) {
		err = core.E("not_found", 404)
	}
	if err != nil {
		return v, err
	}
	_, visible, err := a.projectEvent(ctx, user, v.Actor, v.Event)
	if err == nil && !visible {
		err = core.E("not_found", 404)
	}
	return v, err
}
func (a *App) acknowledgeNotification(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	v, err := a.authorizedNotification(r.Context(), user, r.PathValue("id"))
	if err == nil && !v.Delivery.Bell {
		err = core.E("not_found", 404)
	}
	if err == nil {
		_, err = a.Engine.Exec(r.Context(), `INSERT OR IGNORE INTO notification_reads(user_id,event_id,read_at) VALUES(?,?,?)`, user.ID, v.ID, core.Time(a.Engine.Now()))
	}
	core.Handle(w, r, map[string]bool{"read": true}, err)
}
func (a *App) readAllNotifications(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	if _, err := a.processNotifications(r.Context(), user); err != nil {
		core.Fail(w, r, err)
		return
	}
	count := 0
	var scanBefore int64
	for {
		stored, err := a.notificationStoredRows(r.Context(), user.ID, true, scanBefore)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if len(stored) == 0 {
			break
		}
		for _, v := range stored {
			scanBefore = v.Seq
			if !v.Delivery.Bell || v.Read {
				continue
			}
			_, visible, e := a.projectEvent(r.Context(), user, v.Actor, v.Event)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			if !visible {
				continue
			}
			result, e := a.Engine.Exec(r.Context(), `INSERT OR IGNORE INTO notification_reads(user_id,event_id,read_at) VALUES(?,?,?)`, user.ID, v.ID, core.Time(a.Engine.Now()))
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			n, _ := result.RowsAffected()
			count += int(n)
		}
	}
	core.Reply(w, 200, map[string]any{"read": true, "count": count})
}
func (a *App) presentNotification(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	v, err := a.authorizedNotification(r.Context(), user, r.PathValue("id"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if v.Legacy || !v.Delivery.Popup && !v.Delivery.Sound {
		core.Reply(w, 200, map[string]bool{"claimed": false})
		return
	}
	_, p, err := a.currentNotificationPolicy(r.Context())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	now := a.Engine.Now()
	result, err := a.Engine.Exec(r.Context(), `UPDATE notification_decisions SET presented_at=? WHERE user_id=? AND event_id=? AND presented_at IS NULL AND legacy=0 AND (popup=1 OR sound=1)`, core.Time(now), user.ID, v.ID)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	n, err := result.RowsAffected()
	created, parseErr := time.Parse(time.RFC3339Nano, v.CreatedAt)
	fresh := parseErr == nil && now.Sub(created) <= 90*time.Second && now.Sub(created) >= -5*time.Second
	core.Handle(w, r, map[string]bool{"claimed": n == 1 && fresh && !notifications.QuietAt(p, now) && !notifications.MutedAt(p, now)}, err)
}
