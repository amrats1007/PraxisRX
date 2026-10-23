package core_test

import (
	"database/sql"
	"reflect"
	"sort"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func reorderTargets(t *testing.T, db *sql.DB, action, id string, payload any) []string {
	t.Helper()
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	targets, err := core.DataReorderResources(t.Context(), tx, action, id, payload)
	if err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for _, target := range targets {
		ids = append(ids, target.ID)
	}
	sort.Strings(ids)
	return ids
}

func TestDataReorderResourcesBookingExcludesLockedFutureAndUnchangedNeighbors(t *testing.T) {
	db := dataResourceFixture(t)
	for _, row := range []struct {
		id, day string
		rank    int
	}{{"a", "2026-10-23", 1}, {"b", "2026-10-23", 2}, {"c", "2026-10-23", 3}, {"future", "2026-10-24", 1}} {
		if _, err := db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES(?,'p','','','consult','normal','staff',0,'team-user','now')`, row.id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES(?,?,?)`, row.id, row.day, row.rank); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec(`INSERT INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) VALUES('appointments','appointment','future','',1,1,'team-user','now')`); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"day": "2026-10-23", "targetAppointmentId": "b", "placement": "before"}
	if got := reorderTargets(t, db, "appointment.reorder", "c", payload); !reflect.DeepEqual(got, []string{"b", "c"}) {
		t.Fatalf("changed targets = %v", got)
	}
	payload["targetAppointmentId"] = "b"
	payload["placement"] = "before"
	if got := reorderTargets(t, db, "appointment.reorder", "a", payload); len(got) != 0 {
		t.Fatalf("semantic no-op changed %v", got)
	}
}

func TestDataReorderResourcesQueueUsesCohortAndActualChangedRanks(t *testing.T) {
	db := dataResourceFixture(t)
	for _, row := range []struct {
		id, day string
		rank    int
	}{{"a", "2026-10-23", 1}, {"b", "2026-10-23", 2}, {"c", "2026-10-23", 3}, {"future", "2026-10-24", 4}} {
		if _, err := db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES(?,'p','consult','normal',?||'T09:00:00Z',?||'T09:00:00Z',?,'waiting','[]','now')`, row.id, row.day, row.day, row.rank); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source) VALUES(?,?,'walk-in')`, row.id, row.day); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec(`INSERT INTO data_locks(application_id,resource_type,resource_id,item_key,closed,version,closed_by,closed_at) VALUES('visits','visit','future','',1,1,'team-user','now')`); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"operatingDay": "2026-10-23", "anchorVisitId": "b", "placement": "before"}
	if got := reorderTargets(t, db, "visit.queue", "c", payload); !reflect.DeepEqual(got, []string{"b", "c"}) {
		t.Fatalf("changed targets = %v", got)
	}
	if got := reorderTargets(t, db, "visit.queue", "a", payload); len(got) != 0 {
		t.Fatalf("semantic no-op changed %v", got)
	}
	if _, err := db.Exec(`UPDATE visits SET queue_order=8 WHERE id='c'`); err != nil {
		t.Fatal(err)
	}
	payload["anchorVisitId"] = "a"
	if got := reorderTargets(t, db, "visit.queue", "b", payload); !reflect.DeepEqual(got, []string{"a", "b", "c"}) {
		t.Fatalf("gap normalization omitted target: %v", got)
	}
}

func TestDataReorderResourcesQueueUsesSavedWorkdayAcrossMidnight(t *testing.T) {
	db := dataResourceFixture(t)
	for _, statement := range []string{
		`INSERT INTO clinic_workdays(id,day,starts_at,ends_at,next_day_at,definition,definition_version,created_at) VALUES('wd','2026-10-23','2026-10-23T16:00:00Z','2026-10-24T01:00:00Z','2026-10-24T16:00:00Z','{}',1,'now'),('future-wd','2026-10-24','2026-10-24T16:00:00Z','2026-10-25T01:00:00Z','2026-10-25T16:00:00Z','{}',1,'now')`,
		`INSERT INTO clinic_workday_state(singleton,active_id,observed_version) VALUES(1,'wd',1)`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('a','p','consult','normal','2026-10-24T00:00:00Z','2026-10-24T00:00:00Z',1,'waiting','[]','now'),('b','p','consult','normal','2026-10-24T02:00:00Z','2026-10-24T02:00:00Z',2,'waiting','[]','now'),('future','p','consult','normal','2026-10-24T17:00:00Z','2026-10-24T17:00:00Z',3,'waiting','[]','now')`,
		`INSERT INTO visit_lifecycle(visit_id,workday_id,lifecycle) VALUES('a','wd','open'),('future','future-wd','open')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	payload := map[string]any{"operatingDay": "2026-10-23", "anchorVisitId": "a", "placement": "before"}
	if got := reorderTargets(t, db, "visit.queue", "b", payload); !reflect.DeepEqual(got, []string{"a", "b"}) {
		t.Fatalf("saved boundary targets = %v", got)
	}
}

func TestDataReorderResourcesOtherBookingEffects(t *testing.T) {
	db := dataResourceFixture(t)
	for _, row := range []struct {
		id, day string
		rank    int
	}{{"a", "2026-10-23", 1}, {"b", "2026-10-23", 2}, {"c", "2026-10-23", 4}, {"d", "2026-10-23", 6}, {"future", "2026-10-24", 1}} {
		if _, err := db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES(?,'p','','','consult','normal','staff',0,'team-user','now')`, row.id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES(?,?,?)`, row.id, row.day, row.rank); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Exec(`UPDATE visits SET appointment_id='b' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		action, id string
		payload    map[string]any
		want       []string
	}{
		{"appointment.book", "p", map[string]any{"day": "2026-10-23", "bookingOrder": 3}, []string{"c", "d"}},
		{"appointment.book", "p", map[string]any{"day": "2026-10-23"}, []string{}},
		{"appointment.update", "b", map[string]any{"day": "2026-10-23", "bookingOrder": 5}, []string{"c"}},
		{"appointment.update", "b", map[string]any{"day": "2026-10-24", "bookingOrder": 1}, []string{"future"}},
		{"appointment.update", "b", map[string]any{"day": "2026-10-23"}, []string{}},
		{"appointment.cancel", "b", map[string]any{}, []string{"c", "d"}},
		{"visit.arrive", "p", map[string]any{"appointmentId": "b"}, []string{"c", "d"}},
		{"visit.cancel", "v", map[string]any{}, []string{"c", "d"}},
	} {
		t.Run(tc.action+tc.id+core.JSON(tc.payload), func(t *testing.T) {
			if got := reorderTargets(t, db, tc.action, tc.id, tc.payload); !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("targets=%v want=%v", got, tc.want)
			}
		})
	}
	if _, err := db.Exec(`UPDATE appointments SET status='cancelled' WHERE id='b'`); err != nil {
		t.Fatal(err)
	}
	if got := reorderTargets(t, db, "appointment.update", "b", map[string]any{"day": "2026-10-24"}); len(got) != 0 {
		t.Fatalf("inactive edit shifted %v", got)
	}
}

func TestDataReorderResourcesRestoreOnlyUnrankedSameDayBookings(t *testing.T) {
	db := dataResourceFixture(t)
	for _, statement := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at,status) VALUES('restore','p','2026-10-23T10:00:00Z','','consult','normal','staff',0,'team-user','now','cancelled'),('legacy','p','2026-10-23T11:00:00Z','','consult','normal','staff',0,'team-user','now','scheduled'),('ranked','p','2026-10-23T12:00:00Z','','consult','normal','staff',0,'team-user','now','scheduled'),('future','p','2026-10-24T12:00:00Z','','consult','normal','staff',0,'team-user','now','scheduled')`,
		`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES('ranked','2026-10-23',1)`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	if got := reorderTargets(t, db, "appointment.restore", "restore", map[string]any{}); !reflect.DeepEqual(got, []string{"legacy"}) {
		t.Fatalf("restore targets = %v", got)
	}
}
