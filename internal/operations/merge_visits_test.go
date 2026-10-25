package operations

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestMergeVisitsIncludesClosedAndBookingsWithoutDuplicatingAttendance(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`INSERT INTO patients(id,name,dob,canonical_id,created_at) VALUES('alias','Prior source','2023-01-01','p','now'),('outside','Outside','2023-01-01',NULL,'now')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('attended-booking','alias','2026-10-05T09:00:00Z','2026-10-05T09:20:00Z','consult','normal','staff',10000,'s','now'),('future-booking','q','2026-10-07T09:00:00Z','2026-10-07T09:20:00Z','consult','urgent','staff',10000,'s','now')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,status,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('closed-source','alias','attended-booking','consult','post_consultation','normal','2026-10-05T09:00:00Z','2026-10-05T09:00:00Z',1,'[]','now'),('open-target','q',NULL,'consult','waiting','urgent','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',2,'[]','now'),('outside-visit','outside',NULL,'consult','waiting','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',3,'[]','now')`,
		`INSERT INTO clinic_workdays(id,day,starts_at,ends_at,next_day_at,definition,definition_version,created_at) VALUES('previous','2026-10-05','2026-10-05T00:00:00Z','2026-10-06T00:00:00Z','2026-10-06T00:00:00Z','{"closesAt":"03:00"}',1,'now')`,
		`INSERT INTO visit_lifecycle(visit_id,workday_id,lifecycle,closed_at,close_reason) VALUES('closed-source','previous','closed','2026-10-06T00:00:00Z','workday_rollover')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('hidden-record','alias','closed-source','note','{"text":"PRIVATE_CLINICAL"}','saved','s','now')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	before := mergeState(t, h, []string{"patients", "visits", "appointments", "records", "patient_numbers", "merges", "commands"})
	w := mergeRequest(h, "GET", "patients/p/merge-visits?targetId=q&limit=2", "", "", "", []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w.Header().Get("X-Has-More") != "true" {
		t.Fatal("missing pagination", w.Header())
	}
	var first struct{ Data []map[string]any }
	if err := json.Unmarshal(w.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if len(first.Data) != 2 || first.Data[0]["id"] != "future-booking" || first.Data[1]["id"] != "open-target" {
		t.Fatal(first.Data)
	}
	w = mergeRequest(h, "GET", "patients/p/merge-visits?targetId=q&limit=2&offset=2", "", "", "", []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var last struct{ Data []map[string]any }
	if err := json.Unmarshal(w.Body.Bytes(), &last); err != nil {
		t.Fatal(err)
	}
	if len(last.Data) != 1 || last.Data[0]["id"] != "closed-source" || last.Data[0]["lifecycle"] != "closed" || last.Data[0]["side"] != "source" || last.Data[0]["patientNumber"] == nil {
		t.Fatal(last.Data)
	}
	for _, hidden := range []string{"PRIVATE_CLINICAL", "priceMinor", "guardianId", "outside-visit", "password"} {
		if strings.Contains(w.Body.String(), hidden) {
			t.Fatal("unexpected linked visit detail", hidden, w.Body.String())
		}
	}
	if after := mergeState(t, h, []string{"patients", "visits", "appointments", "records", "patient_numbers", "merges", "commands"}); !reflect.DeepEqual(before, after) {
		t.Fatal("read changed original data")
	}
	for _, permissions := range [][]string{{"patients.read"}, {"patients.merge"}} {
		if out := mergeRequest(h, "GET", "patients/p/merge-visits?targetId=q", "", "", "", permissions); out.Code != 403 {
			t.Fatal("missing AND permission", permissions, out.Code)
		}
	}
}

func TestMergeVisitsSortsDayBookingsByDateAndPosition(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('a-position-two','p','','','consult','normal','staff',10000,'s','now'),('z-position-one','q','','','consult','normal','staff',10000,'s','now'),('earlier-booking','q','','','consult','normal','staff',10000,'s','now')`,
		`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES('a-position-two','2026-10-07',2),('z-position-one','2026-10-07',1),('earlier-booking','2026-10-05',1)`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	seedReceptionVisit(t, h, "timed-middle", "p", "post_consultation", "2026-10-06T09:00:00Z", 1)
	var got []string
	for _, suffix := range []string{"&limit=2", "&limit=2&offset=2"} {
		w := mergeRequest(h, "GET", "patients/p/merge-visits?targetId=q"+suffix, "", "", "", []string{"patients.read", "patients.merge"})
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var out struct{ Data []map[string]any }
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		for _, row := range out.Data {
			got = append(got, row["id"].(string))
		}
	}
	if !reflect.DeepEqual(got, []string{"z-position-one", "a-position-two", "timed-middle", "earlier-booking"}) {
		t.Fatal("day bookings are not in date/position order", got)
	}
}
