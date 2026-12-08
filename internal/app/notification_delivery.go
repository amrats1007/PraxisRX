package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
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
	Actor        string
	Applications sql.NullString
}

// Read immutable command scopes with each bounded batch. Current permissions
// are still checked by projectEventWithApplications; no authorization is cached.
func notificationApplicationSQL(user core.Actor) string {
	if user.Portal != "staff" || user.ApplicationLevels == nil {
		return "NULL"
	}
	return `(SELECT ca.applications FROM command_applications ca JOIN commands c ON c.actor_id=ca.actor_id AND c.command_key=ca.command_key WHERE c.actor_id=o.actor_id AND c.action=o.action AND c.resource=o.resource AND c.created_at=o.created_at LIMIT 1)`
}

func (a *App) projectNotification(ctx context.Context, user core.Actor, source notificationSource) (Event, bool, error) {
	return a.projectEventWithApplications(ctx, user, source.Actor, source.Event, &source.Applications)
}

// For managed accounts, immutable nonempty command scopes completely determine
// visibility of ordinary events. Aggregate identical scopes in SQL, then check
// them against this request's current grants. Legacy/special events still use
// the full projection below; guardian authorization is never aggregated.
func (a *App) scopedUnreadCount(ctx context.Context, user core.Actor) (int, error) {
	if user.Portal != "staff" || user.ApplicationLevels == nil {
		return 0, nil
	}
	query := `SELECT application_scopes,COUNT(*) FROM notification_unread WHERE user_id=? AND event_action NOT IN ('data.close','data.open','application.close','application.open') AND NOT (` + notifications.UnscopedUnreadPredicate + `) GROUP BY application_scopes`
	rows, err := a.Engine.DB.QueryContext(ctx, query, user.ID)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var raw string
		var n int
		if err := rows.Scan(&raw, &n); err != nil {
			return 0, err
		}
		var apps []string
		if err := json.Unmarshal([]byte(raw), &apps); err != nil {
			return 0, err
		}
		for _, id := range apps {
			if core.ApplicationLevel(user, id) >= 1 {
				count += n
				break
			}
		}
	}
	return count, rows.Err()
}

type notificationItem struct {
	Event
	Kind          string                 `json:"kind,omitempty"`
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
	// Each account owns its cursor and decisions, so accounts never wait on each other.
	defer a.notificationLocks.lock(user.ID)()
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
	var cursor, high int64
	err = a.Engine.DB.QueryRowContext(ctx, `SELECT seq FROM notification_cursors WHERE user_id=?`, user.ID).Scan(&cursor)
	if errors.Is(err, sql.ErrNoRows) {
		// An account never receives events that happened before it existed. The
		// legacy window above only applies to accounts older than that history.
		var created int64
		if err = a.Engine.DB.QueryRowContext(ctx, `SELECT COALESCE(MAX(o.seq),0) FROM outbox o JOIN users u ON u.id=? WHERE o.seq>? AND julianday(o.created_at)<julianday(u.created_at)`, user.ID, start).Scan(&created); err != nil {
			return 0, err
		}
		if created > start {
			start = created
		}
		if _, err = a.Engine.Exec(ctx, `INSERT OR IGNORE INTO notification_cursors(user_id,seq) VALUES(?,?)`, user.ID, start); err != nil {
			return 0, err
		}
		err = a.Engine.DB.QueryRowContext(ctx, `SELECT seq FROM notification_cursors WHERE user_id=?`, user.ID).Scan(&cursor)
	}
	if err != nil {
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
	// Stored versions from before the simple policy are never evaluated; events
	// a recipient has not caught up on follow the first simple policy instead.
	var modern *notificationVersion
	for i := range versions {
		if versions[i].Policy.Schema == notifications.PolicySchema {
			modern = &versions[i]
			break
		}
	}
	for cursor < high {
		rows, err := a.Engine.DB.QueryContext(ctx, `SELECT o.seq,o.id,o.actor_id,o.action,o.resource,o.created_at,`+notificationApplicationSQL(user)+` FROM outbox o WHERE o.seq>? AND o.seq<=? ORDER BY o.seq LIMIT 300`, cursor, high)
		if err != nil {
			return cursor, err
		}
		batch := []notificationSource{}
		for rows.Next() {
			var v notificationSource
			if err = rows.Scan(&v.Seq, &v.ID, &v.Actor, &v.Action, &v.Resource, &v.CreatedAt, &v.Applications); err != nil {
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
		// Only delivered notifications are stored. An event that is not a curated
		// kind, or whose kind is turned off, leaves no row; the cursor still moves.
		decisions := make([][]any, 0, len(batch))
		for _, source := range batch {
			version, deliver, e := a.notificationDecision(ctx, user, source, versions, modern)
			if e != nil {
				return cursor, e
			}
			if !deliver.Bell {
				continue
			}
			legacy := source.Seq <= baseline
			presentationStatus := "normal"
			if deliver.Quiet {
				presentationStatus = "quiet"
			}
			decisions = append(decisions, []any{user.ID, source.ID, source.Seq, version, true, deliver.Popup && !legacy, deliver.Sound && !legacy, "delivered", "", "", legacy, presentationStatus})
		}
		nextCursor := batch[len(batch)-1].Seq
		// One durable commit per bounded batch, not one disk flush per event.
		// Cursor and decisions roll back together after cancellation or failure.
		err = a.Engine.WriteTransaction(ctx, func(tx *sql.Tx) error {
			statement, err := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO notification_decisions(user_id,event_id,seq,policy_version,bell,popup,sound,decision,reason_ar,reason_en,legacy,presentation_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
			if err != nil {
				return err
			}
			defer statement.Close()
			for _, values := range decisions {
				if _, err := statement.ExecContext(ctx, values...); err != nil {
					return err
				}
			}
			_, err = tx.ExecContext(ctx, `UPDATE notification_cursors SET seq=MAX(seq,?) WHERE user_id=?`, nextCursor, user.ID)
			return err
		})
		if err != nil {
			return cursor, err
		}
		cursor = nextCursor
	}
	return cursor, nil
}

// notificationDecision decides one outbox event for one recipient. The cheap
// checks run first: most events are not curated kinds and stop before any SQL.
func (a *App) notificationDecision(ctx context.Context, user core.Actor, source notificationSource, versions []notificationVersion, modern *notificationVersion) (int64, notifications.Delivery, error) {
	if source.Actor == user.ID || modern == nil {
		return 0, notifications.Delivery{}, nil
	}
	kind, origin, ok := notifications.SourceFor(user.Portal, source.Action)
	if !ok {
		return 0, notifications.Delivery{}, nil
	}
	version := *modern
	for _, v := range versions {
		if v.From <= source.Seq && v.Policy.Schema == notifications.PolicySchema {
			version = v
		}
	}
	instant, err := time.Parse(time.RFC3339Nano, source.CreatedAt)
	if err != nil {
		instant = a.Engine.Now()
	}
	deliver := notifications.Evaluate(version.Policy, kind, instant)
	if !deliver.Bell || origin.Requires != "" && !core.CanAny(user, origin.Requires) {
		return 0, notifications.Delivery{}, nil
	}
	if origin.Primary {
		primary, err := a.primaryCommandEvent(ctx, source, origin.AlsoFrom)
		if err != nil || !primary {
			return 0, notifications.Delivery{}, err
		}
	}
	projected, visible, err := a.projectNotification(ctx, user, source)
	if err != nil || !visible || !origin.Accept(projected.Action) {
		return 0, notifications.Delivery{}, err
	}
	allowed, err := a.notificationTargetAllowed(ctx, user, origin, source, projected)
	if err != nil || !allowed {
		return 0, notifications.Delivery{}, err
	}
	return version.Version, deliver, nil
}

// primaryCommandEvent tells a command's own event apart from the rows it adds
// for other bookings. also names a command whose same-instant row still counts.
func (a *App) primaryCommandEvent(ctx context.Context, source notificationSource, also string) (bool, error) {
	var primary bool
	err := a.Engine.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM commands WHERE actor_id=? AND action=? AND resource=? AND created_at=?)
 OR (?<>'' AND EXISTS(SELECT 1 FROM commands WHERE actor_id=? AND action=? AND created_at=?))`,
		source.Actor, source.Action, source.Resource, source.CreatedAt, also, source.Actor, also, source.CreatedAt).Scan(&primary)
	return primary, err
}

// notificationTargetAllowed narrows a visible event to the person it concerns.
func (a *App) notificationTargetAllowed(ctx context.Context, user core.Actor, origin notifications.Source, source notificationSource, projected Event) (bool, error) {
	if origin.Requester {
		var requester string
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT requested_by FROM refunds WHERE id=?`, source.Resource).Scan(&requester)
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		return err == nil && requester == user.ID, err
	}
	if user.Portal != "guardian" {
		return true, nil
	}
	if source.Action == "test.result" {
		var patient string
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT patient_id FROM test_orders WHERE id=?`, source.Resource).Scan(&patient)
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if err = a.fileScope(ctx, a.Engine.DB, user, patient, "", source.Resource, source.Actor, false); err != nil {
			var denied *core.Error
			if errors.As(err, &denied) && (denied.Status == 403 || denied.Status == 404) {
				return false, nil
			}
			return false, err
		}
		return true, nil
	}
	if strings.HasPrefix(projected.Action, "appointment.") {
		var bound bool
		err := a.Engine.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM appointments ap JOIN bindings b ON b.patient_id=ap.patient_id JOIN users u ON u.id=b.guardian_id
 WHERE ap.id=? AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)`, projected.Resource, user.ID).Scan(&bound)
		return bound, err
	}
	return true, nil
}

type notificationStored struct {
	notificationSource
	Delivery      notifications.Channels
	PolicyVersion int64
	Legacy        bool
}

func (a *App) notificationStoredRows(ctx context.Context, user core.Actor, bellOnly bool, before int64) ([]notificationStored, error) {
	return a.notificationRows(ctx, user, bellOnly, false, before)
}

func (a *App) notificationRows(ctx context.Context, user core.Actor, bellOnly, unreadOnly bool, before int64) ([]notificationStored, error) {
	query, args := notificationRowsQuery(user, bellOnly, unreadOnly, before)
	return a.scanNotificationRows(ctx, query, args)
}

func (a *App) notificationUnscopedUnreadRows(ctx context.Context, user core.Actor, before int64) ([]notificationStored, error) {
	query, args := notificationRowsQueryMode(user, true, true, before, true)
	return a.scanNotificationRows(ctx, query, args)
}

func (a *App) scanNotificationRows(ctx context.Context, query string, args []any) ([]notificationStored, error) {
	rows, err := a.Engine.DB.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []notificationStored{}
	for rows.Next() {
		var v notificationStored
		if err = rows.Scan(&v.Seq, &v.ID, &v.Actor, &v.Action, &v.Resource, &v.CreatedAt, &v.Delivery.Bell, &v.Delivery.Popup, &v.Delivery.Sound, &v.PolicyVersion, &v.Legacy, &v.Read, &v.Applications); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func notificationRowsQuery(user core.Actor, bellOnly, unreadOnly bool, before int64) (string, []any) {
	return notificationRowsQueryMode(user, bellOnly, unreadOnly, before, false)
}

func notificationRowsQueryMode(user core.Actor, bellOnly, unreadOnly bool, before int64, unscopedOnly bool) (string, []any) {
	from := `notification_decisions d JOIN outbox o ON o.id=d.event_id`
	sequence := "d.seq"
	applications := notificationApplicationSQL(user)
	if unreadOnly {
		// Drive the query from unread entries, independently of years of read history.
		from = `notification_unread unread CROSS JOIN notification_decisions d ON d.user_id=unread.user_id AND d.event_id=unread.event_id CROSS JOIN outbox o ON o.id=d.event_id`
		sequence = "unread.seq"
		if user.Portal == "staff" && user.ApplicationLevels != nil {
			applications = "unread.application_scopes"
		}
	}
	query := `SELECT o.seq,o.id,o.actor_id,o.action,o.resource,o.created_at,d.bell,d.popup,d.sound,d.policy_version,d.legacy,EXISTS(SELECT 1 FROM notification_reads r WHERE r.user_id=d.user_id AND r.event_id=d.event_id),` + applications + ` FROM ` + from + ` WHERE d.user_id=? AND d.decision='delivered'`
	args := []any{user.ID}
	if unscopedOnly && unreadOnly && user.Portal == "staff" && user.ApplicationLevels != nil {
		query += ` AND (` + notifications.UnscopedUnreadPredicate + `)`
	}
	if bellOnly {
		query += ` AND d.bell=1`
	}
	if unreadOnly {
		query += ` AND unread.user_id=?`
		args = append(args, user.ID)
	}
	if before > 0 {
		query += ` AND ` + sequence + `<?`
		args = append(args, before)
	}
	return query + ` ORDER BY ` + sequence + ` DESC LIMIT 300`, args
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
	scanBefore := before
pageLoop:
	for {
		stored, e := a.notificationStoredRows(r.Context(), user, channel == "bell", scanBefore)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		if len(stored) == 0 {
			break
		}
		for _, v := range stored {
			scanBefore = v.Seq
			projected, visible, e := a.projectNotification(r.Context(), user, v.notificationSource)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			if !visible {
				continue
			}
			if len(items) >= limit {
				hasMore = true
				break pageLoop
			}
			item := notificationItem{Event: projected, TitleAr: "إشعار", TitleEn: "Notification", Delivery: v.Delivery, PolicyVersion: v.PolicyVersion}
			if kind, origin, ok := notifications.SourceFor(user.Portal, v.Action); ok {
				item.Kind, item.TitleAr, item.TitleEn = kind.ID, origin.TitleAr, origin.TitleEn
			}
			items = append(items, item)
		}
	}
	if r.URL.RawQuery == "" {
		core.Reply(w, 200, items)
		return
	}
	// Re-authorize every unread bell item, preserving revocation/privacy rules.
	// Already-read history needs no projection merely to count the badge.
	unread, err = a.scopedUnreadCount(r.Context(), user)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	scanBefore = 0
	for {
		stored, e := a.notificationUnscopedUnreadRows(r.Context(), user, scanBefore)
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		if len(stored) == 0 {
			break
		}
		for _, v := range stored {
			scanBefore = v.Seq
			_, visible, e := a.projectNotification(r.Context(), user, v.notificationSource)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			if visible {
				unread++
			}
		}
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
	core.Reply(w, 200, map[string]any{"items": items, "hasMore": hasMore, "nextBefore": next, "unread": unread, "latestSeq": cursor, "serverNow": core.Time(now), "presentation": map[string]any{"durationSeconds": notifications.PresentationSeconds, "volume": notifications.PresentationVolume, "quiet": notifications.QuietAt(policy, now), "muted": false}})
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
		stored, err := a.notificationRows(r.Context(), user, true, true, scanBefore)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if len(stored) == 0 {
			break
		}
		visibleIDs := make([]string, 0, len(stored))
		for _, v := range stored {
			scanBefore = v.Seq
			if !v.Delivery.Bell || v.Read {
				continue
			}
			_, visible, e := a.projectNotification(r.Context(), user, v.notificationSource)
			if e != nil {
				core.Fail(w, r, e)
				return
			}
			if !visible {
				continue
			}
			visibleIDs = append(visibleIDs, v.ID)
		}
		if len(visibleIDs) == 0 {
			continue
		}
		batchCount := 0
		err = a.Engine.WriteTransaction(r.Context(), func(tx *sql.Tx) error {
			stmt, err := tx.PrepareContext(r.Context(), `INSERT OR IGNORE INTO notification_reads(user_id,event_id,read_at) VALUES(?,?,?)`)
			if err != nil {
				return err
			}
			defer stmt.Close()
			readAt := core.Time(a.Engine.Now())
			for _, id := range visibleIDs {
				result, err := stmt.ExecContext(r.Context(), user.ID, id, readAt)
				if err != nil {
					return err
				}
				n, err := result.RowsAffected()
				if err != nil {
					return err
				}
				batchCount += int(n)
			}
			return nil
		})
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		count += batchCount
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
	core.Handle(w, r, map[string]bool{"claimed": n == 1 && fresh && !notifications.QuietAt(p, now)}, err)
}
