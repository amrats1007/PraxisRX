package core_test

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func setWorkday(t *testing.T, db *sql.DB, start, end string, next bool) {
	t.Helper()
	_, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule',?,'now') ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=version+1`, fmt.Sprintf(`{"workday":{"startsAt":%q,"endsAt":%q,"endsNextDay":%v}}`, start, end, next))
	if err != nil {
		t.Fatal(err)
	}
}
func seedWorkdayVisit(t *testing.T, db *sql.DB, id, status, at string) {
	t.Helper()
	_, err := db.Exec(`INSERT OR IGNORE INTO patients(id,name,created_at) VALUES('wd-p','Patient','now');`)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES(?,'wd-p','consult','normal',?,?,1,?,'[]',?)`, id, at, at, status, at)
	if err != nil {
		t.Fatal(err)
	}
}
func workdayTime(raw string) time.Time {
	v, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		panic(err)
	}
	return v
}

func TestSingleCutoffClosesAllStatusesAtSixAndRetainsHistory(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-26T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"closesAt":"06:00","closesNextDay":true}}','now')`); err != nil {
		t.Fatal(err)
	}
	for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		seedWorkdayVisit(t, db, status, status, core.Time(now))
	}
	if _, err := db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('six-room','in_room',?,'doctor')`, core.Time(now)); err != nil {
		t.Fatal(err)
	}
	for _, at := range []string{"2026-10-26T23:59:59+03:00", "2026-10-27T00:00:00+03:00", "2026-10-27T05:59:59+03:00"} {
		now = workdayTime(at)
		if err := e.SyncWorkday(t.Context()); err != nil {
			t.Fatal(err)
		}
		var n int
		if err := db.QueryRow(`SELECT count(*) FROM visit_lifecycle WHERE lifecycle='open'`).Scan(&n); err != nil || n != 4 {
			t.Fatal(at, n, err)
		}
	}
	now = workdayTime("2026-10-27T06:00:00+03:00")
	for i := 0; i < 2; i++ {
		if err := e.SyncWorkday(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		var actual, closed string
		var version int
		if err := db.QueryRow(`SELECT v.status,l.closed_at,v.version FROM visits v JOIN visit_lifecycle l ON l.visit_id=v.id WHERE v.id=? AND l.lifecycle='closed'`, status).Scan(&actual, &closed, &version); err != nil || actual != status || closed != "2026-10-27T03:00:00Z" || version != 2 {
			t.Fatal(actual, closed, version, err)
		}
	}
	var exited string
	if err := db.QueryRow(`SELECT exited_at FROM room_sessions WHERE id='six-room'`).Scan(&exited); err != nil || exited != "2026-10-27T03:00:00Z" {
		t.Fatal(exited, err)
	}
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM outbox WHERE action='workday_rollover'`).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
}

func TestSingleCutoffReplacesLegacyDefinitionAfterSavedBoundary(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-26T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	seedWorkdayVisit(t, db, "legacy", "waiting", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE settings SET value='{"workday":{"closesAt":"06:00","closesNextDay":true}}',version=version+1 WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	w, _ := core.ReadWorkday(t.Context(), db, now)
	if w.NextDayAt != "2026-10-27T09:00:00Z" {
		t.Fatal(w)
	}
	now = workdayTime("2026-10-27T12:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	w, _ = core.ReadWorkday(t.Context(), db, now)
	if w.Day != "2026-10-27" || w.StartsAt != "2026-10-27T09:00:00Z" || w.NextDayAt != "2026-10-28T03:00:00Z" {
		t.Fatal(w)
	}
	seedWorkdayVisit(t, db, "transition", "waiting", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-30T13:00:00+02:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var closed string
	if err := db.QueryRow(`SELECT closed_at FROM visit_lifecycle WHERE visit_id='transition'`).Scan(&closed); err != nil || closed != "2026-10-28T03:00:00Z" {
		t.Fatal(closed, err)
	}
	w, _ = core.ReadWorkday(t.Context(), db, now)
	if w.Day != "2026-10-30" || w.NextDayAt != "2026-10-31T04:00:00Z" {
		t.Fatal(w)
	}
}

func TestChangedCutoffNeverReusesTheClosedBookingDate(t *testing.T) {
	for _, tc := range []struct{ before, after, boundary, wantDay, wantClose string }{
		{`{"closesAt":"06:00","closesNextDay":true}`, `{"closesAt":"07:00","closesNextDay":true}`, "2026-10-27T06:00:00+03:00", "2026-10-27", "2026-10-28T04:00:00Z"},
		{`{"closesAt":"22:00","closesNextDay":false}`, `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-26T22:00:00+03:00", "2026-10-27", "2026-10-28T03:00:00Z"},
	} {
		t.Run(tc.boundary, func(t *testing.T) {
			e, db := engine(t)
			now := workdayTime("2026-10-26T13:00:00+03:00")
			e.Now = func() time.Time { return now }
			if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule',?,'now')`, `{"workday":`+tc.before+`}`); err != nil {
				t.Fatal(err)
			}
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(`UPDATE settings SET value=?,version=version+1 WHERE key='schedule'`, `{"workday":`+tc.after+`}`); err != nil {
				t.Fatal(err)
			}
			now = workdayTime(tc.boundary)
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			w, err := core.ReadWorkday(t.Context(), db, now)
			if err != nil || w.Day != tc.wantDay || w.NextDayAt != tc.wantClose {
				t.Fatal(w, err)
			}
		})
	}
}

func TestWorkdayNoDefinitionPreservesLegacyVisits(t *testing.T) {
	e, db := engine(t)
	seedWorkdayVisit(t, db, "old", "in_room", "2026-01-01T12:00:00Z")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	w, err := core.ReadWorkday(t.Context(), db, e.Now())
	if err != nil || w != nil {
		t.Fatal(w, err)
	}
	var count int
	db.QueryRow(`SELECT count(*) FROM visit_lifecycle`).Scan(&count)
	if count != 0 {
		t.Fatal(count)
	}
}

func TestWorkdayFirstActivationUsesArrivalAndRolloverPreservesStates(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-23T01:00:00+03:00")
	e.Now = func() time.Time { return now }
	for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		seedWorkdayVisit(t, db, status, status, "2026-10-22T13:00:00+03:00")
	}
	seedWorkdayVisit(t, db, "old", "waiting", "2026-10-22T11:59:59+03:00")
	db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','in_room','2026-10-22T13:05:00+03:00','doctor')`)
	db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('in_room','2026-10-23','walk-in','')`)
	setWorkday(t, db, "12:00", "22:00", false)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	w, err := core.ReadWorkday(t.Context(), db, now)
	if err != nil || w.Day != "2026-10-22" {
		t.Fatal(w, err)
	}
	var count int
	db.QueryRow(`SELECT count(*) FROM visit_lifecycle WHERE lifecycle='open'`).Scan(&count)
	if count != 4 {
		t.Fatalf("open=%d", count)
	}
	now = workdayTime("2026-10-23T12:00:00+03:00")
	for i := 0; i < 2; i++ {
		if err := e.SyncWorkday(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		var actual, closed string
		var version int
		err := db.QueryRow(`SELECT v.status,l.closed_at,v.version FROM visits v JOIN visit_lifecycle l ON l.visit_id=v.id WHERE v.id=?`, status).Scan(&actual, &closed, &version)
		if err != nil || actual != status || closed != core.Time(now) || version != 2 {
			t.Fatal(actual, closed, version, err)
		}
	}
	var exited string
	var actor sql.NullString
	db.QueryRow(`SELECT exited_at,exited_by FROM room_sessions WHERE id='room'`).Scan(&exited, &actor)
	if exited != core.Time(now) || actor.Valid {
		t.Fatal(exited, actor)
	}
	db.QueryRow(`SELECT count(*) FROM audit WHERE action='workday_rollover' AND resource=?`, w.ID).Scan(&count)
	if count != 1 {
		t.Fatalf("rollover audit %d", count)
	}
}

func TestWorkdayPendingStartAndDowntimeKeepSavedBoundary(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	seedWorkdayVisit(t, db, "v", "waiting", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	setWorkday(t, db, "09:00", "20:00", false)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	w, _ := core.ReadWorkday(t.Context(), db, now)
	if w.NextDayAt != core.Time(workdayTime("2026-10-23T12:00:00+03:00")) {
		t.Fatal(w)
	}
	now = workdayTime("2026-10-23T13:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	w, _ = core.ReadWorkday(t.Context(), db, now)
	if w.StartsAt != core.Time(workdayTime("2026-10-23T12:00:00+03:00")) || w.NextDayAt != core.Time(workdayTime("2026-10-24T09:00:00+03:00")) {
		t.Fatal(w)
	}
	now = workdayTime("2026-10-28T13:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var closed string
	db.QueryRow(`SELECT closed_at FROM visit_lifecycle WHERE visit_id='v'`).Scan(&closed)
	if closed != core.Time(workdayTime("2026-10-23T12:00:00+03:00")) {
		t.Fatal(closed)
	}
	var count int
	db.QueryRow(`SELECT count(*) FROM clinic_workdays`).Scan(&count)
	if count != 3 {
		t.Fatalf("unnecessary empty days: %d", count)
	}
}

func TestWorkdayClosedCommandsRejectBeforeReplayAndFailedMutationKeepsRollover(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	seedWorkdayVisit(t, db, "v", "waiting", core.Time(now))
	a := core.Actor{ID: "actor", Permissions: []string{"*"}}
	_, err := e.Command(t.Context(), a, "cached", "visit.queue", "v", nil, func(*sql.Tx) (any, error) { return true, nil })
	if err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-23T12:00:00+03:00")
	_, err = e.Command(t.Context(), a, "failed", "test", "", nil, func(*sql.Tx) (any, error) { return nil, errors.New("expected failure") })
	if err == nil {
		t.Fatal("expected failed callback")
	}
	for _, action := range []string{"visit.queue", "visit.room_entry", "visit.room_exit", "visit.restore", "visit.carry_forward", "visit.cancel", "visit.registration", "visit.payment_choice", "visit.finish"} {
		key := action
		if action == "visit.queue" {
			key = "cached"
		}
		_, err = e.Command(context.Background(), a, key, action, "v", nil, func(*sql.Tx) (any, error) { t.Fatal("closed operational callback executed"); return true, nil })
		var typed *core.Error
		if !errors.As(err, &typed) || typed.Code != "visit_closed" {
			t.Fatalf("%s: %v", action, err)
		}
	}
	_, err = e.Command(t.Context(), a, "medical", "test", "v", nil, func(*sql.Tx) (any, error) { return true, nil })
	if err != nil {
		t.Fatal(err)
	}
}

func TestWorkdayClosedVisitDoesNotDiscloseLifecycleWithoutCommandPermission(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	seedWorkdayVisit(t, db, "v", "waiting", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-23T12:00:00+03:00")
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('actor','staff','actor','Actor','hash','[]','now')`); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(t.Context(), core.Actor{ID: "actor", Portal: "staff"}, "forbidden-closed", "visit.queue", "v", nil, func(*sql.Tx) (any, error) { t.Fatal("unauthorized callback executed"); return nil, nil })
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "forbidden" {
		t.Fatalf("permission should precede lifecycle: %v", err)
	}
}

func TestWorkdayEndOnlyChangeWaitsForNextDayAndKeepsOldBounds(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	original, _ := core.ReadWorkday(t.Context(), db, now)
	setWorkday(t, db, "12:00", "23:00", false)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	current, _ := core.ReadWorkday(t.Context(), db, now)
	if *current != *original {
		t.Fatalf("current bounds changed: %+v %+v", original, current)
	}
	now = workdayTime("2026-10-23T12:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	current, _ = core.ReadWorkday(t.Context(), db, now)
	if current.EndsAt != core.Time(workdayTime("2026-10-23T23:00:00+03:00")) {
		t.Fatal(current)
	}
	var oldEnd string
	db.QueryRow(`SELECT ends_at FROM clinic_workdays WHERE id=?`, original.ID).Scan(&oldEnd)
	if oldEnd != original.EndsAt {
		t.Fatal(oldEnd)
	}
}

func TestWorkdayActivatedDefinitionCannotBeRemovedBySettingsCommand(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(t.Context(), core.Actor{ID: "actor", Permissions: []string{"*"}}, "remove-workday", "settings.update", "schedule", map[string]any{"value": map[string]any{}}, func(tx *sql.Tx) (any, error) {
		_, err := tx.Exec(`UPDATE settings SET value='{}',version=version+1 WHERE key='schedule'`)
		return true, err
	})
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "workday_definition_required" || typed.Status != 400 {
		t.Fatalf("removal should be rejected: %v", err)
	}
	var raw string
	db.QueryRow(`SELECT value FROM settings WHERE key='schedule'`).Scan(&raw)
	if raw == "{}" {
		t.Fatal("rejected setting persisted")
	}
}

func TestWorkdayRolloverFailureRollsBackLifecycleRoomAndEvents(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	seedWorkdayVisit(t, db, "v", "in_room", core.Time(now))
	db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-22T13:00:00+03:00','doctor')`)
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TRIGGER fail_workday_event BEFORE INSERT ON outbox WHEN NEW.action='workday_rollover' BEGIN SELECT RAISE(ABORT,'no event'); END`); err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-23T12:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err == nil {
		t.Fatal("expected rollover failure")
	}
	var lifecycle string
	var version int
	var exited sql.NullString
	if err := db.QueryRow(`SELECT l.lifecycle,v.version,rs.exited_at FROM visits v JOIN visit_lifecycle l ON l.visit_id=v.id JOIN room_sessions rs ON rs.visit_id=v.id WHERE v.id='v'`).Scan(&lifecycle, &version, &exited); err != nil || lifecycle != "open" || version != 1 || exited.Valid {
		t.Fatal(lifecycle, version, exited, err)
	}
	if _, err := db.Exec(`DROP TRIGGER fail_workday_event`); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	failures := make(chan error, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); failures <- e.SyncWorkday(t.Context()) }()
	}
	wg.Wait()
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	var n int
	db.QueryRow(`SELECT count(*) FROM outbox WHERE action='workday_rollover'`).Scan(&n)
	if n != 1 {
		t.Fatal(n)
	}
}

func TestWorkdayRestartDoesNotRewriteClosedBoundaryOrRepeatEvents(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-22T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	seedWorkdayVisit(t, db, "v", "in_room", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-25T15:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var sequence int
	var name, path string
	if err := db.QueryRow(`PRAGMA database_list`).Scan(&sequence, &name, &path); err != nil {
		t.Fatal(err)
	}
	db.Close()
	reopened, err := store.Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	restarted := core.New(reopened)
	restarted.Now = func() time.Time { return now }
	if err := restarted.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var at string
	var version, count int
	if err := reopened.QueryRow(`SELECT l.closed_at,v.version FROM visit_lifecycle l JOIN visits v ON v.id=l.visit_id WHERE v.id='v'`).Scan(&at, &version); err != nil || at != core.Time(workdayTime("2026-10-23T12:00:00+03:00")) || version != 2 {
		t.Fatal(at, version, err)
	}
	reopened.QueryRow(`SELECT count(*) FROM audit WHERE action='workday_rollover'`).Scan(&count)
	if count != 1 {
		t.Fatal(count)
	}
}

func TestWorkdayCommandUsesOneInstantWhenWallClockCrossesBoundary(t *testing.T) {
	e, db := engine(t)
	before := workdayTime("2026-10-23T11:59:59+03:00")
	after := before.Add(2 * time.Second)
	e.Now = func() time.Time { return before }
	setWorkday(t, db, "12:00", "22:00", false)
	seedWorkdayVisit(t, db, "v", "waiting", "2026-10-22T13:00:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	calls := 0
	e.Now = func() time.Time {
		calls++
		if calls == 1 {
			return before
		}
		return after
	}
	_, err := e.Command(t.Context(), core.Actor{ID: "actor", Permissions: []string{"*"}}, "clock-crossing", "visit.queue", "v", nil, func(tx *sql.Tx) (any, error) {
		if !e.CommandTime(tx).Equal(before) {
			t.Fatal("callback command time drifted")
		}
		return true, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	var lifecycle string
	db.QueryRow(`SELECT lifecycle FROM visit_lifecycle WHERE visit_id='v'`).Scan(&lifecycle)
	if lifecycle != "open" {
		t.Fatal("command changed operating day between authorization and completion", lifecycle)
	}
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	db.QueryRow(`SELECT lifecycle FROM visit_lifecycle WHERE visit_id='v'`).Scan(&lifecycle)
	if lifecycle != "closed" {
		t.Fatal(lifecycle)
	}
}

func TestWorkdayFirstActivationRetainsSubsecondHalfOpenBoundary(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-23T13:00:00+03:00")
	e.Now = func() time.Time { return now }
	setWorkday(t, db, "12:00", "22:00", false)
	boundary := workdayTime("2026-10-23T12:00:00+03:00")
	seedWorkdayVisit(t, db, "before", "waiting", core.Time(boundary.Add(-time.Nanosecond)))
	seedWorkdayVisit(t, db, "exact", "waiting", core.Time(boundary))
	seedWorkdayVisit(t, db, "after", "waiting", core.Time(boundary.Add(time.Nanosecond)))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct{ id, lifecycle string }{{"before", "closed"}, {"exact", "open"}, {"after", "open"}} {
		var lifecycle string
		db.QueryRow(`SELECT lifecycle FROM visit_lifecycle WHERE visit_id=?`, test.id).Scan(&lifecycle)
		if lifecycle != test.lifecycle {
			t.Fatalf("%s lifecycle %s want %s", test.id, lifecycle, test.lifecycle)
		}
	}
}
