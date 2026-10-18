package operations

import (
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"path/filepath"
	"testing"
	"time"
)

func TestRoomEntryRequiresVitalsAndDoesNotFinalizeAtExit(t *testing.T) {
	ctx := context.Background()
	db, err := store.Open(ctx, filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	e := core.New(db)
	e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	a := core.Actor{ID: "d", Portal: "staff", Permissions: []string{"*"}}
	_, err = db.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('d','staff','doctor','Doctor','test','[\"*\"]',?)", core.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("INSERT INTO patients(id,name,dob,gender,created_at) VALUES('p','Child','2023-01-01','female',?)", core.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v','p','examination','normal',?,?,1,'[\"chiefComplaint\",\"weight\",\"temperature\"]',?)", core.Time(e.Now()), core.Time(e.Now()), core.Time(e.Now()))
	if err != nil {
		t.Fatal(err)
	}
	seedConsultation(t, &harness{t: t, db: db, e: e}, "v", 10000, true)
	s := New(e)
	if _, err = s.RoomEntry(ctx, a, "a", "v", 1); err == nil {
		t.Fatal("missing intake admitted")
	}
	_, err = db.Exec(`UPDATE visits SET chief_complaint='fever',observations='{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:55:00Z"},"temperature":{"value":38,"unit":"°C","measuredAt":"2026-10-06T08:55:00Z"}}' WHERE id='v'`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.RoomEntry(ctx, a, "b", "v", 1); err != nil {
		t.Fatal(err)
	}
	if _, err = s.RoomExit(ctx, a, "c", "v", 2, ""); err != nil {
		t.Fatal(err)
	}
	var final *string
	var rooms int
	db.QueryRow("SELECT clinical_finalized_at FROM visits WHERE id='v'").Scan(&final)
	db.QueryRow("SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL").Scan(&rooms)
	if final != nil || rooms != 0 {
		t.Fatal("exit finalized clinical record or left room occupied")
	}
}
