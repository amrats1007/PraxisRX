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

func TestMergeBookingsCarryFullVisitTabDetails(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at,arrived_at,status) VALUES('full-booking','p','2026-10-07T09:00:00Z','2026-10-07T09:20:00Z','consult','urgent','guardian','BOOKING_NOTES',10000,'s','2026-10-01T08:00:00Z','2026-10-07T09:05:00Z','scheduled')`,
		`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES('full-booking','2026-10-07',2)`,
		`INSERT INTO appointment_intake(appointment_id,chief_complaint) VALUES('full-booking','BOOKING_COMPLAINT')`,
		`INSERT INTO appointment_doctor_notes(appointment_id,note) VALUES('full-booking','BOOKING_DOCTOR_NOTE')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	read := func(permissions []string) (map[string]any, string) {
		t.Helper()
		w := mergeRequest(h, "GET", "patients/p/merge-visits?targetId=q", "", "", "", permissions)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var out struct{ Data []map[string]any }
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		if len(out.Data) != 1 || out.Data[0]["id"] != "full-booking" {
			t.Fatal(out.Data)
		}
		return out.Data[0], w.Body.String()
	}
	detail, body := read([]string{"patients.read", "patients.merge", "visits.intake"})
	for field, want := range map[string]any{
		"bookingDay":     "2026-10-07",
		"bookingOrder":   float64(2),
		"startAt":        "2026-10-07T09:00:00Z",
		"endAt":          "2026-10-07T09:20:00Z",
		"arrivedAt":      "2026-10-07T09:05:00Z",
		"createdAt":      "2026-10-01T08:00:00Z",
		"notes":          "BOOKING_NOTES",
		"chiefComplaint": "BOOKING_COMPLAINT",
		"doctorNote":     "BOOKING_DOCTOR_NOTE",
		"status":         "scheduled",
		"side":           "source",
	} {
		if detail[field] != want {
			t.Fatalf("booking %s: got %v want %v", field, detail[field], want)
		}
	}
	for _, internal := range []string{"priceMinor", "actorId"} {
		if strings.Contains(body, internal) {
			t.Fatal("booking response exposes internal fields", internal, body)
		}
	}
	hidden, _ := read([]string{"patients.read", "patients.merge"})
	for _, field := range []string{"chiefComplaint", "doctorNote"} {
		if _, ok := hidden[field]; ok {
			t.Fatal("clinical booking detail leaked without intake permission", field)
		}
	}
	if hidden["notes"] != "BOOKING_NOTES" {
		t.Fatal("registration notes missing", hidden)
	}
}

func TestMergeVisitDetailsFollowStoredReadPermissions(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "detail-visit", "p", "post_consultation", "2026-10-06T09:00:00Z", 1)
	for _, statement := range []string{
		`UPDATE visits SET chief_complaint='MERGE_COMPLAINT',observations='{"weight":{"value":20,"unit":"kg"}}' WHERE id='detail-visit'`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at) VALUES('merge-room','detail-visit','2026-10-06T09:01:00Z','s','2026-10-06T09:11:00Z')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	for _, clinical := range []bool{false, true} {
		for _, storedClinical := range []bool{false, true} {
			permissions := []string{"patients.read", "patients.merge"}
			if clinical {
				permissions = append(permissions, "clinical.read")
			}
			storedPermissions := []string{"patients.read", "patients.merge"}
			if storedClinical {
				storedPermissions = append(storedPermissions, "clinical.read")
			}
			storedJSON, err := json.Marshal(storedPermissions)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, string(storedJSON)); err != nil {
				t.Fatal(err)
			}
			w := mergeRequest(h, "GET", "patients/p/merge-visits?targetId=q", "", "", "", permissions)
			if w.Code != 200 {
				t.Fatal(w.Code, w.Body.String())
			}
			var result struct{ Data []map[string]any }
			if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if len(result.Data) != 1 {
				t.Fatal(result.Data)
			}
			visit := result.Data[0]
			if sessions, ok := visit["roomSessions"].([]any); !ok || len(sessions) != 1 {
				t.Fatal("missing room detail", visit)
			}
			_, hasComplaint := visit["chiefComplaint"]
			_, hasMeasurements := visit["observations"]
			if hasComplaint != (clinical && storedClinical) || hasMeasurements != (clinical && storedClinical) {
				t.Fatal("incorrect clinical projection", clinical, visit)
			}
			for _, hidden := range []string{"priceMinor", "patientName", "enteredBy", "observationHistory"} {
				if strings.Contains(w.Body.String(), hidden) {
					t.Fatal("unexpected field", hidden, w.Body.String())
				}
			}
		}
	}
}
