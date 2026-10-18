package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestFlexibleRoomMigrationPreservesSessionsAndPerVisitUniqueness(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-room.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if db != nil {
			db.Close()
		}
	}()
	normalized := strings.ReplaceAll(Schema, "\r\n", "\n")
	legacy := strings.Replace(normalized, "DROP INDEX IF EXISTS single_room;\nCREATE UNIQUE INDEX IF NOT EXISTS active_room_visit ON room_sessions(visit_id) WHERE exited_at IS NULL;", "CREATE UNIQUE INDEX IF NOT EXISTS single_room ON room_sessions((1)) WHERE exited_at IS NULL;", 1)
	if legacy == normalized {
		t.Fatal("legacy fixture did not replace the room index")
	}
	for _, statement := range []string{legacy,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Synthetic','before')`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('a','p','consultation','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'[]','2026-10-06T08:00:00Z'),('b','p','consultation','normal','2026-10-06T08:30:00Z','2026-10-06T08:30:00Z',2,'[]','2026-10-06T08:30:00Z')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('closed','a','before','actor','after','actor'),('active','a','now','actor',NULL,NULL)`} {
		if _, err = db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	for i := 0; i < 2; i++ {
		db, err = Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var entered, actor string
		if err = db.QueryRow(`SELECT entered_at,entered_by FROM room_sessions WHERE id='active' AND exited_at IS NULL`).Scan(&entered, &actor); err != nil || entered != "now" || actor != "actor" {
			t.Fatal(entered, actor, err)
		}
		var old, closed int
		db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='single_room'`).Scan(&old)
		db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE id='closed' AND exited_at='after' AND exited_by='actor'`).Scan(&closed)
		if old != 0 || closed != 1 {
			t.Fatal(old, closed)
		}
		if i == 0 {
			if _, err = db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('other','b','now','actor')`); err != nil {
				t.Fatal(err)
			}
		}
		if _, err = db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('duplicate','a','now','actor')`); err == nil {
			t.Fatal("duplicate active visit accepted")
		}
		db.Close()
	}
}
