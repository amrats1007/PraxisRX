package core_test

import (
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestChangedCutoffUpdatesCurrentDayAndClosesAtNewDeadline(t *testing.T) {
	for _, definition := range []string{`{"closesAt":"04:14","closesNextDay":true}`, `{"startsAt":"04:14","endsAt":"22:00","endsNextDay":false}`} {
		t.Run(definition, func(t *testing.T) {
			e, db := engine(t)
			now := workdayTime("2026-10-24T22:40:00+03:00")
			e.Now = func() time.Time { return now }
			if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule',?,'now')`, `{"workday":`+definition+`}`); err != nil {
				t.Fatal(err)
			}
			for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
				seedWorkdayVisit(t, db, status, status, core.Time(now))
			}
			if _, err := db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('new-cutoff-room','in_room',?,'doctor')`, core.Time(now)); err != nil {
				t.Fatal(err)
			}
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			before, _ := core.ReadWorkday(t.Context(), db, now)
			if _, err := db.Exec(`UPDATE settings SET value='{"workday":{"closesAt":"22:45","closesNextDay":false}}',version=version+1 WHERE key='schedule'`); err != nil {
				t.Fatal(err)
			}
			if err := e.SyncWorkday(t.Context()); err != nil {
				t.Fatal(err)
			}
			current, _ := core.ReadWorkday(t.Context(), db, now)
			if current.ID != before.ID || current.StartsAt != before.StartsAt || current.Day != "2026-10-24" || current.NextDayAt != "2026-10-24T19:45:00Z" {
				t.Fatal("new deadline did not apply to active day", current)
			}
			now = now.Add(5 * time.Minute)
			for i := 0; i < 2; i++ {
				if err := e.SyncWorkday(t.Context()); err != nil {
					t.Fatal(err)
				}
			}
			var closed, events int
			db.QueryRow(`SELECT COUNT(*) FROM visit_lifecycle WHERE lifecycle='closed' AND closed_at='2026-10-24T19:45:00Z'`).Scan(&closed)
			db.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='workday_rollover'`).Scan(&events)
			if closed != 4 || events != 1 {
				t.Fatal("new deadline did not close all states exactly once", closed, events)
			}
			var exit string
			if err := db.QueryRow(`SELECT exited_at FROM room_sessions WHERE id='new-cutoff-room'`).Scan(&exit); err != nil || exit != "2026-10-24T19:45:00Z" {
				t.Fatal(exit, err)
			}
		})
	}
}

func TestChangedCutoffAlreadyPendingFromPreviousRuntimeClosesImmediately(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-24T22:40:00+03:00")
	e.Now = func() time.Time { return now }
	if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"closesAt":"04:14","closesNextDay":true}}','now')`); err != nil {
		t.Fatal(err)
	}
	seedWorkdayVisit(t, db, "waiting", "waiting", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE settings SET value='{"workday":{"closesAt":"22:45","closesNextDay":false}}',version=version+1 WHERE key='schedule'; UPDATE clinic_workday_state SET observed_version=2,pending_definition='{"closesAt":"22:45"}',pending_version=2`); err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-24T23:00:00+03:00")
	seedWorkdayVisit(t, db, "late-room", "in_room", "2026-10-24T19:50:00Z")
	if _, err := db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('late-room-session','late-room','2026-10-24T19:55:00Z','doctor')`); err != nil {
		t.Fatal(err)
	}
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var closed int
	db.QueryRow(`SELECT COUNT(*) FROM visit_lifecycle WHERE lifecycle='closed' AND closed_at=?`, core.Time(now)).Scan(&closed)
	if closed != 2 {
		t.Fatal("already-saved cutoff stayed pending", closed)
	}
	w, _ := core.ReadWorkday(t.Context(), db, now)
	if w.Day != "2026-10-25" || w.StartsAt != core.Time(now) || w.NextDayAt != "2026-10-25T19:45:00Z" {
		t.Fatal("transition reused a closed visit date or overlapped the closed day", w)
	}
	var pending int
	db.QueryRow(`SELECT COUNT(*) FROM clinic_workday_state WHERE pending_definition IS NOT NULL`).Scan(&pending)
	if pending != 0 {
		t.Fatal("applied cutoff remains pending")
	}
}

func TestChangedCutoffCanExtendCurrentDayWithoutChangingClosedHistory(t *testing.T) {
	e, db := engine(t)
	now := workdayTime("2026-10-24T22:40:00+03:00")
	e.Now = func() time.Time { return now }
	if _, err := db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"closesAt":"22:45","closesNextDay":false}}','now')`); err != nil {
		t.Fatal(err)
	}
	seedWorkdayVisit(t, db, "previous-day", "waiting", "2026-10-23T10:00:00Z")
	seedWorkdayVisit(t, db, "current", "waiting", core.Time(now))
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var oldClose string
	db.QueryRow(`SELECT closed_at FROM visit_lifecycle WHERE visit_id='previous-day'`).Scan(&oldClose)
	if oldClose != "2026-10-23T19:45:00Z" {
		t.Fatal(oldClose)
	}
	if _, err := db.Exec(`UPDATE settings SET value='{"workday":{"closesAt":"23:30","closesNextDay":false}}',version=version+1 WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	now = workdayTime("2026-10-24T22:45:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	var life, retained string
	db.QueryRow(`SELECT lifecycle FROM visit_lifecycle WHERE visit_id='current'`).Scan(&life)
	db.QueryRow(`SELECT closed_at FROM visit_lifecycle WHERE visit_id='previous-day'`).Scan(&retained)
	if life != "open" || retained != oldClose {
		t.Fatal("extension closed current visit early or rewrote history", life, retained)
	}
	now = workdayTime("2026-10-24T23:30:00+03:00")
	if err := e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	db.QueryRow(`SELECT lifecycle FROM visit_lifecycle WHERE visit_id='current'`).Scan(&life)
	if life != "closed" {
		t.Fatal(life)
	}
}
