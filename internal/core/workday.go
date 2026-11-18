package core

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/workday"
)

type Workday struct {
	ID        string `json:"id"`
	Day       string `json:"day"`
	StartsAt  string `json:"startsAt"`
	EndsAt    string `json:"endsAt"`
	NextDayAt string `json:"nextDayAt"`
}
type workdayQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

// ReadWorkday reads the authoritative persisted interval. Reconcile before
// opening an operational read, never from inside an existing transaction.
func ReadWorkday(ctx context.Context, q workdayQueryer, now time.Time) (*Workday, error) {
	var w Workday
	err := q.QueryRowContext(ctx, `SELECT w.id,w.day,w.starts_at,w.ends_at,w.next_day_at FROM clinic_workday_state s JOIN clinic_workdays w ON w.id=s.active_id WHERE s.singleton=1`).Scan(&w.ID, &w.Day, &w.StartsAt, &w.EndsAt, &w.NextDayAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &w, nil
}

func visitIDSQL(alias string) string {
	if alias == "" {
		return "visits.id"
	}
	return alias + ".id"
}
func OpenVisitSQL(alias string) string {
	return `NOT EXISTS(SELECT 1 FROM visit_lifecycle vl_open WHERE vl_open.visit_id=` + visitIDSQL(alias) + ` AND vl_open.lifecycle='closed')`
}

// OperationalVisitIDsSQL reads the small active set, including legacy/new
// arrivals pending reconciliation. The insertion trigger and startup backfill
// maintain pending IDs; reconciliation removes them only after lifecycle exists.
// Keep OpenVisitSQL for individual/history reads that do not need this index.
const OperationalVisitIDsSQL = `(SELECT visit_id FROM visit_lifecycle WHERE lifecycle='open'
 UNION SELECT p.visit_id FROM workday_pending_visits p WHERE NOT EXISTS(
 SELECT 1 FROM visit_lifecycle l WHERE l.visit_id=p.visit_id AND l.lifecycle='closed'))`

// workday_day is deliberately distinct from registration's operating_day.
func VisitLifecycleFields(alias string) string {
	id := visitIDSQL(alias)
	return `COALESCE((SELECT vl.lifecycle FROM visit_lifecycle vl WHERE vl.visit_id=` + id + `),'open') AS lifecycle,(SELECT vl.closed_at FROM visit_lifecycle vl WHERE vl.visit_id=` + id + `) AS closed_at,(SELECT wd.day FROM visit_lifecycle vl JOIN clinic_workdays wd ON wd.id=vl.workday_id WHERE vl.visit_id=` + id + `) AS workday_day`
}

func (e *Engine) SyncWorkday(ctx context.Context) error {
	if err := e.mu.Lock(ctx); err != nil {
		return err
	}
	defer e.mu.Unlock()
	return e.syncWorkdayLocked(ctx, e.Now())
}

// CommandTime provides one server instant for operational timestamps and day
// selection inside a Command callback, even if wall time passes a boundary.
// Outside a registered command transaction it returns the current server time.
func (e *Engine) CommandTime(tx *sql.Tx) time.Time {
	if instant, ok := e.commandTimes.Load(tx); ok {
		return instant.(time.Time)
	}
	return e.Now()
}
func (e *Engine) syncWorkdayLocked(ctx context.Context, now time.Time) error {
	tx, err := e.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = e.reconcileWorkday(ctx, tx, now); err != nil {
		return err
	}
	return tx.Commit()
}

type savedWorkday struct {
	Workday
	Definition workday.Definition
	Version    int64
}

// CROSS JOIN deliberately fixes the outer loop to the small pending set.
// Without it SQLite can scan the entire visit archive on every read/command,
// even when no arrivals are pending. No clock or lifecycle state is cached.
const pendingWorkdayVisitsSQL = `SELECT v.id,v.arrived_at FROM workday_pending_visits p CROSS JOIN visits v WHERE v.id=p.visit_id AND NOT EXISTS(SELECT 1 FROM visit_lifecycle l WHERE l.visit_id=p.visit_id)`

func readSavedWorkday(ctx context.Context, tx *sql.Tx) (savedWorkday, int64, *workday.Definition, int64, error) {
	var w savedWorkday
	var raw string
	var observed int64
	var pending sql.NullString
	var pendingVersion sql.NullInt64
	err := tx.QueryRowContext(ctx, `SELECT w.id,w.day,w.starts_at,w.ends_at,w.next_day_at,w.definition,w.definition_version,s.observed_version,s.pending_definition,s.pending_version FROM clinic_workday_state s JOIN clinic_workdays w ON w.id=s.active_id WHERE s.singleton=1`).Scan(&w.ID, &w.Day, &w.StartsAt, &w.EndsAt, &w.NextDayAt, &raw, &w.Version, &observed, &pending, &pendingVersion)
	if err != nil {
		return w, 0, nil, 0, err
	}
	if err = json.Unmarshal([]byte(raw), &w.Definition); err != nil {
		return w, 0, nil, 0, err
	}
	var d *workday.Definition
	if pending.Valid {
		d = &workday.Definition{}
		if err = json.Unmarshal([]byte(pending.String), d); err != nil {
			return w, 0, nil, 0, err
		}
	}
	return w, observed, d, pendingVersion.Int64, nil
}
func saveWorkday(ctx context.Context, tx *sql.Tx, b workday.Bounds, d workday.Definition, version int64, now time.Time) (savedWorkday, error) {
	w := savedWorkday{Workday: Workday{ID: ID(), Day: b.Day, StartsAt: Time(b.StartsAt), EndsAt: Time(b.EndsAt), NextDayAt: Time(b.NextDayAt)}, Definition: d, Version: version}
	_, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO clinic_workdays(id,day,starts_at,ends_at,next_day_at,definition,definition_version,created_at) VALUES(?,?,?,?,?,?,?,?)`, w.ID, w.Day, w.StartsAt, w.EndsAt, w.NextDayAt, JSON(d), version, Time(now))
	if err != nil {
		return w, err
	}
	err = tx.QueryRowContext(ctx, `SELECT id FROM clinic_workdays WHERE starts_at=?`, w.StartsAt).Scan(&w.ID)
	return w, err
}

func (e *Engine) reconcileWorkday(ctx context.Context, tx *sql.Tx, now time.Time) error {
	var schedule struct {
		Workday *workday.Definition `json:"workday"`
	}
	var raw string
	var version int64
	err := tx.QueryRowContext(ctx, `SELECT value,version FROM settings WHERE key='schedule'`).Scan(&raw, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return requireActivatedWorkdayDefinition(ctx, tx)
	}
	if err != nil {
		return err
	}
	if err = json.Unmarshal([]byte(raw), &schedule); err != nil {
		return err
	}
	if schedule.Workday == nil {
		return requireActivatedWorkdayDefinition(ctx, tx)
	}
	if err = schedule.Workday.Validate(); err != nil {
		return err
	}
	w, observed, pending, pendingVersion, err := readSavedWorkday(ctx, tx)
	if errors.Is(err, sql.ErrNoRows) {
		b, err := workday.Current(*schedule.Workday, now)
		if err != nil {
			return err
		}
		w, err = saveWorkday(ctx, tx, b, *schedule.Workday, version, now)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO clinic_workday_state(singleton,active_id,observed_version) VALUES(1,?,?)`, w.ID, version); err != nil {
			return err
		}
	} else if err != nil {
		return err
	} else {
		if observed != version {
			pending, pendingVersion = schedule.Workday, version
			if *pending == w.Definition {
				pending = nil
			}
			var value any
			var pv any
			if pending != nil {
				value, pv = JSON(pending), pendingVersion
			}
			if _, err = tx.ExecContext(ctx, `UPDATE clinic_workday_state SET observed_version=?,pending_definition=?,pending_version=? WHERE singleton=1`, version, value, pv); err != nil {
				return err
			}
		}
		boundary, err := time.Parse(time.RFC3339Nano, w.NextDayAt)
		if err != nil {
			return err
		}
		cutoffDay := w.Day
		today := now.In(workday.Location()).Format("2006-01-02")
		if w.Day > today && now.Before(boundary) {
			definition, definitionVersion := w.Definition, w.Version
			if pending != nil {
				definition, definitionVersion = *pending, pendingVersion
			}
			if definition.ClosesAt != "" {
				bounds, err := workday.ForDay(definition, today)
				if err != nil {
					return err
				}
				if now.Before(bounds.NextDayAt) {
					// A same-day closure advances to tomorrow before its calendar
					// date. Extending today's cutoff can reuse that empty segment,
					// without reopening or rewriting the previously closed one.
					var assigned bool
					if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM visit_lifecycle WHERE workday_id=?)`, w.ID).Scan(&assigned); err != nil {
						return err
					}
					if !assigned {
						cutoffDay = today
						// Also repair an extension already consumed by an older runtime.
						pending, pendingVersion = &definition, definitionVersion
					}
				}
			}
		}
		appliedCutoff := false
		if pending != nil && pending.ClosesAt != "" && now.Before(boundary) {
			// A closure-time edit applies to the current open visit date,
			// including pending edits saved by an older runtime. Never rewrite
			// a day that already reached its previously effective deadline.
			var closed bool
			if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM workday_closures WHERE workday_id=?)`, w.ID).Scan(&closed); err != nil {
				return err
			}
			if !closed {
				bounds, err := workday.ForDay(*pending, cutoffDay)
				if err != nil {
					return err
				}
				boundary = bounds.NextDayAt
				if !boundary.After(now) {
					// A retroactive edit closes now, rather than fabricating a
					// room exit/visit closure before an already-recorded arrival.
					boundary = now
				}
				w.Day, w.EndsAt, w.NextDayAt = cutoffDay, Time(boundary), Time(boundary)
				w.Definition, w.Version = *pending, pendingVersion
				if _, err = tx.ExecContext(ctx, `UPDATE clinic_workdays SET day=?,ends_at=?,next_day_at=?,definition=?,definition_version=? WHERE id=?`, w.Day, w.EndsAt, w.NextDayAt, JSON(w.Definition), w.Version, w.ID); err != nil {
					return err
				}
				if _, err = tx.ExecContext(ctx, `UPDATE clinic_workday_state SET pending_definition=NULL,pending_version=NULL WHERE singleton=1`); err != nil {
					return err
				}
				pending, appliedCutoff = nil, true
			}
		}
		if !now.Before(boundary) {
			if err = closeWorkday(ctx, tx, w, now); err != nil {
				return err
			}
			d, v := w.Definition, w.Version
			if pending != nil {
				d, v = *pending, pendingVersion
			}
			var b workday.Bounds
			if (pending != nil || appliedCutoff) && d.ClosesAt != "" {
				// Never reuse a closed visit date or overlap the previous interval,
				// especially when a retroactive cutoff edit just closed it now.
				b, err = workday.Transition(d, w.Day, boundary)
				if err != nil {
					return err
				}
				w, err = saveWorkday(ctx, tx, b, d, v, now)
				if err != nil {
					return err
				}
				if !now.Before(b.NextDayAt) {
					if err = closeWorkday(ctx, tx, w, now); err != nil {
						return err
					}
					b, err = workday.Current(d, now)
					if err != nil {
						return err
					}
					w, err = saveWorkday(ctx, tx, b, d, v, now)
					if err != nil {
						return err
					}
				}
			} else if pending != nil && d.StartsAt != w.Definition.StartsAt {
				day := boundary.In(workday.Location()).Format("2006-01-02")
				nextDay := boundary.In(workday.Location()).AddDate(0, 0, 1).Format("2006-01-02")
				next, err := workday.Civil(nextDay, d.StartsAt)
				if err != nil {
					return err
				}
				old, err := workday.ForDay(w.Definition, day)
				if err != nil {
					return err
				}
				end := old.EndsAt
				if end.After(next) {
					end = next
				}
				b = workday.Bounds{Day: day, StartsAt: boundary, EndsAt: end, NextDayAt: next}
				w, err = saveWorkday(ctx, tx, b, d, v, now)
				if err != nil {
					return err
				}
				if !now.Before(next) {
					if err = closeWorkday(ctx, tx, w, now); err != nil {
						return err
					}
					b, err = workday.Current(d, now)
					if err != nil {
						return err
					}
					w, err = saveWorkday(ctx, tx, b, d, v, now)
					if err != nil {
						return err
					}
				}
			} else {
				b, err = workday.Current(d, now)
				if err != nil {
					return err
				}
				w, err = saveWorkday(ctx, tx, b, d, v, now)
				if err != nil {
					return err
				}
			}
			if _, err = tx.ExecContext(ctx, `UPDATE clinic_workday_state SET active_id=?,pending_definition=NULL,pending_version=NULL WHERE singleton=1`, w.ID); err != nil {
				return err
			}
		}
	}
	// Attach newly registered and legacy visits by actual attendance. Calendar-day
	// registration metadata predating this feature is deliberately ignored.
	rows, err := tx.QueryContext(ctx, pendingWorkdayVisitsSQL)
	if err != nil {
		return err
	}
	type arrival struct{ id, at string }
	var arrivals []arrival
	for rows.Next() {
		var a arrival
		if err = rows.Scan(&a.id, &a.at); err != nil {
			rows.Close()
			return err
		}
		arrivals = append(arrivals, a)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, a := range arrivals {
		at, err := time.Parse(time.RFC3339Nano, a.at)
		if err != nil {
			return fmt.Errorf("invalid visit arrival %s: %w", a.id, err)
		}
		var assigned savedWorkday
		var defRaw string
		err = tx.QueryRowContext(ctx, `SELECT id,day,starts_at,ends_at,next_day_at,definition,definition_version FROM clinic_workdays WHERE julianday(starts_at)<=julianday(?) AND julianday(next_day_at)>julianday(?) ORDER BY starts_at DESC LIMIT 1`, a.at, a.at).Scan(&assigned.ID, &assigned.Day, &assigned.StartsAt, &assigned.EndsAt, &assigned.NextDayAt, &defRaw, &assigned.Version)
		if errors.Is(err, sql.ErrNoRows) {
			b, err := workday.Current(w.Definition, at)
			if err != nil {
				return err
			}
			assigned, err = saveWorkday(ctx, tx, b, w.Definition, w.Version, now)
			if err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_lifecycle(visit_id,workday_id,lifecycle) VALUES(?,?,'open')`, a.id, assigned.ID); err != nil {
			return err
		}
		boundary, err := time.Parse(time.RFC3339Nano, assigned.NextDayAt)
		if err != nil {
			return err
		}
		if !now.Before(boundary) {
			if err = closeWorkday(ctx, tx, assigned, now); err != nil {
				return err
			}
		}
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM workday_pending_visits WHERE EXISTS(SELECT 1 FROM visit_lifecycle l WHERE l.visit_id=workday_pending_visits.visit_id)`); err != nil {
		return err
	}
	return nil
}

func requireActivatedWorkdayDefinition(ctx context.Context, tx *sql.Tx) error {
	var activated bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM clinic_workday_state WHERE singleton=1)`).Scan(&activated); err != nil {
		return err
	}
	if activated {
		return E("workday_definition_required", http.StatusBadRequest)
	}
	return nil
}

func closeWorkday(ctx context.Context, tx *sql.Tx, w savedWorkday, now time.Time) error {
	stamp := Time(now)
	if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO room_session_closures(session_id,reason,executed_at) SELECT rs.id,'workday_rollover',? FROM room_sessions rs JOIN visit_lifecycle l ON l.visit_id=rs.visit_id WHERE l.workday_id=? AND l.lifecycle='open' AND rs.exited_at IS NULL`, stamp, w.ID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE room_sessions SET exited_at=?,exited_by=NULL WHERE exited_at IS NULL AND visit_id IN(SELECT visit_id FROM visit_lifecycle WHERE workday_id=? AND lifecycle='open')`, w.NextDayAt, w.ID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE visits SET version=version+1 WHERE id IN(SELECT visit_id FROM visit_lifecycle WHERE workday_id=? AND lifecycle='open')`, w.ID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE visit_lifecycle SET lifecycle='closed',closed_at=?,close_reason='workday_rollover' WHERE workday_id=? AND lifecycle='open'`, w.NextDayAt, w.ID); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO workday_closures(workday_id,closed_at,executed_at) VALUES(?,?,?)`, w.ID, w.NextDayAt, stamp)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil || n == 0 {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES(?,'system','workday_rollover',?,?,?)`, ID(), w.ID, stamp, RequestID(ctx)); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'system','workday_rollover',?,?)`, ID(), w.ID, stamp)
	return err
}

func requireOpenOperationalVisit(ctx context.Context, tx *sql.Tx, action, resource string) error {
	switch action {
	case "visit.room_entry", "visit.room_exit", "visit.restore", "visit.carry_forward", "visit.queue", "visit.queue_reorder", "visit.cancel", "visit.unarrive", "visit.registration", "visit.payment_choice", "visit.finish":
	default:
		return nil
	}
	if strings.TrimSpace(resource) == "" {
		return nil
	}
	var closed bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM visit_lifecycle WHERE visit_id=? AND lifecycle='closed')`, resource).Scan(&closed); err != nil {
		return err
	}
	if closed {
		return E("visit_closed", http.StatusConflict)
	}
	return nil
}
