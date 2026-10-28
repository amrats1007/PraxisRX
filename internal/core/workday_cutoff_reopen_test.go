package core_test

import (
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestExtendedCutoffRestoresTodayWithoutReopeningClosedVisits(t *testing.T) {
	for _, tc := range []struct {
		name, definition, deadline string
	}{
		{"same day", `{"closesAt":"18:00"}`, "2026-10-26T15:00:00Z"},
		{"next day", `{"closesAt":"14:52","closesNextDay":true}`, "2026-10-27T11:52:00Z"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e, db := engine(t)
			now := workdayTime("2026-10-26T14:50:00+03:00")
			e.Now = func() time.Time { return now }
			if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"closesAt":"14:52"}}','now')`); err != nil {
				t.Fatal(err)
			}
			for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
				seedWorkdayVisit(t, db, status, status, core.Time(now))
			}
			if _, err := db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('closed-room','in_room',?,'doctor')`, core.Time(now)); err != nil {
				t.Fatal(err)
			}
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			now = workdayTime("2026-10-26T14:52:00+03:00")
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			before, err := core.ReadWorkday(t.Context(), db, now)
			if err != nil || before.Day != "2026-10-27" {
				t.Fatal("same-day closure did not advance date", before, err)
			}
			now = now.Add(time.Minute)
			if _, err := db.Exec(`UPDATE settings SET value=?,version=version+1 WHERE key='schedule'`, `{"workday":`+tc.definition+`}`); err != nil {
				t.Fatal(err)
			}
			for i := 0; i < 2; i++ {
				if err := e.SyncWorkday(t.Context()); err != nil {
					t.Fatal(err)
				}
			}
			current, err := core.ReadWorkday(t.Context(), db, now)
			if err != nil || current.Day != "2026-10-26" || current.NextDayAt != tc.deadline || current.StartsAt != before.StartsAt {
				t.Fatal("extension left today's attendance blocked or changed the saved start", current, err)
			}
			var closed, events int
			if err := db.QueryRow(`SELECT COUNT(*) FROM visit_lifecycle l JOIN visits v ON v.id=l.visit_id JOIN clinic_workdays w ON w.id=l.workday_id WHERE l.lifecycle='closed' AND l.closed_at='2026-10-26T11:52:00Z' AND v.version=2 AND v.status=v.id AND w.day='2026-10-26' AND w.next_day_at='2026-10-26T11:52:00Z'`).Scan(&closed); err != nil || closed != 4 {
				t.Fatal("extension rewrote closed visit history", closed, err)
			}
			var exit string
			if err := db.QueryRow(`SELECT exited_at FROM room_sessions WHERE id='closed-room'`).Scan(&exit); err != nil || exit != "2026-10-26T11:52:00Z" {
				t.Fatal("extension changed a recorded room exit", exit, err)
			}
			if err := db.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='workday_rollover'`).Scan(&events); err != nil || events != 1 {
				t.Fatal("extension repeated closure events", events, err)
			}
			seedWorkdayVisit(t, db, "new-arrival", "waiting", core.Time(now))
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			now = workdayTime(tc.deadline)
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			var day, closedAt string
			if err := db.QueryRow(`SELECT w.day,l.closed_at FROM visit_lifecycle l JOIN clinic_workdays w ON w.id=l.workday_id WHERE l.visit_id='new-arrival' AND l.lifecycle='closed'`).Scan(&day, &closedAt); err != nil || day != "2026-10-26" || closedAt != tc.deadline {
				t.Fatal("new arrival did not use the restored date and deadline", day, closedAt, err)
			}
		})
	}
}

func TestExtendedCutoffRepairsAlreadySavedFutureDateAfterRestart(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-26T15:00:00+03:00")
	e.Now = func() time.Time { return now }
	if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"closesAt":"14:52"}}','now')`); err != nil {
		t.Fatal(err)
	}
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	// The previous runtime applied the extension to tomorrow and consumed its
	// setting version. A restart must heal this without another settings edit.
	if _, err := db.Exec(`UPDATE settings SET value='{"workday":{"closesAt":"14:52","closesNextDay":true}}',version=version+1 WHERE key='schedule';
		UPDATE clinic_workdays SET ends_at='2026-10-28T11:52:00Z',next_day_at='2026-10-28T11:52:00Z',definition='{"closesAt":"14:52","closesNextDay":true}',definition_version=2 WHERE id=(SELECT active_id FROM clinic_workday_state);
		UPDATE clinic_workday_state SET observed_version=2`); err != nil {
		t.Fatal(err)
	}
	restarted := core.New(db)
	restarted.Now = func() time.Time { return now }
	if err := restarted.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	current, err := core.ReadWorkday(t.Context(), db, now)
	if err != nil || current.Day != "2026-10-26" || current.NextDayAt != "2026-10-27T11:52:00Z" {
		t.Fatal("already-saved extension still blocks today after restart", current, err)
	}
}

func TestExtendedCutoffPreservesValidCurrentDateEditAfterMidnight(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-26T15:00:00+03:00")
	e.Now = func() time.Time { return now }
	if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"closesAt":"14:52"}}','now')`); err != nil {
		t.Fatal(err)
	}
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	// Tomorrow's interval has become a valid current calendar date. Its new
	// deadline belongs to that date, even if no patients have arrived yet.
	now = workdayTime("2026-10-27T05:00:00+03:00")
	if _, err := db.Exec(`UPDATE settings SET value='{"workday":{"closesAt":"06:00","closesNextDay":true}}',version=version+1 WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := e.SyncWorkday(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	restarted := core.New(db)
	restarted.Now = func() time.Time { return now }
	if err := restarted.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	current, err := core.ReadWorkday(t.Context(), db, now)
	if err != nil || current.Day != "2026-10-27" || current.NextDayAt != "2026-10-28T03:00:00Z" {
		t.Fatal("valid current date was rolled backward after midnight", current, err)
	}
}
