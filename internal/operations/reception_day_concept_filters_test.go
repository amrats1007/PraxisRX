package operations

import (
	"fmt"
	"testing"
)

func TestReceptionArrivedFilterIncludesOperationalVisitStatesBeforePagination(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "previous", "p", "waiting", "2026-10-05T08:00:00Z", 1)
	seedReceptionVisit(t, h, "waiting", "p", "waiting", "2026-10-06T08:00:00Z", 2)
	seedReceptionVisit(t, h, "room", "q", "in_room", "2026-10-06T08:00:00Z", 3)
	seedReceptionVisit(t, h, "post", "p", "post_consultation", "2026-10-06T08:00:00Z", 4)
	seedReceptionVisit(t, h, "tomorrow", "p", "waiting", "2026-10-07T08:00:00Z", 5)
	seedReceptionVisit(t, h, "old-post", "p", "post_consultation", "2026-10-05T08:00:00Z", 6)
	seedFilterAppointment(t, h, "expected", "q", "2026-10-06T11:00:00Z", "normal", "phone", "scheduled", "2026-10-06T08:00:00Z")
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room-session','room','2026-10-06T08:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	want := []string{"previous", "waiting", "room", "post"}
	for _, offset := range []int{0, 1, 2, 3, 8} {
		data := receptionData(t, h, fmt.Sprintf("?status=arrived&sort=queue&limit=1&offset=%d", offset), "queue.read")
		rows := data["rows"].([]any)
		if offset < len(want) {
			if len(rows) != 1 || rows[0].(map[string]any)["visitId"] != want[offset] || rows[0].(map[string]any)["kind"] != "visit" {
				t.Fatal(offset, rows)
			}
		} else if len(rows) != 0 {
			t.Fatal("out-of-range page retained rows", rows)
		}
		counts := data["counts"].(map[string]any)
		if counts["expected"] != float64(1) || counts["waiting"] != float64(2) || counts["previous"] != float64(1) || counts["inRoom"] != float64(1) {
			t.Fatal("status-independent counts must include every matching cohort", offset, counts)
		}
		if data["hasMore"] != (offset < len(want)-1) || data["room"].(map[string]any)["visitId"] != "room" {
			t.Fatal("pagination or independent occupied room changed", offset, data)
		}
	}
	var changed int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits WHERE version<>1`).Scan(&changed); err != nil || changed != 0 {
		t.Fatal("read filter changed visits", changed, err)
	}
}

func TestReceptionNeedsPreparationFilterIncludesNotStartedAndIncompleteBeforePagination(t *testing.T) {
	h := setup(t)
	for i, id := range []string{"not-started", "incomplete", "prepared"} {
		status := "waiting"
		if id == "prepared" {
			status = "in_room"
		}
		seedReceptionVisit(t, h, id, "p", status, "2026-10-06T08:00:00Z", i+1)
		seedConsultation(t, h, id, 0, false)
		complaint, observations := "", "{}"
		if id != "not-started" {
			complaint = "private symptom"
		}
		if id == "prepared" {
			observations = `{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}`
		}
		if _, err := h.db.Exec(`UPDATE visits SET requirements='["chiefComplaint","weight"]',chief_complaint=?,observations=? WHERE id=?`, complaint, observations, id); err != nil {
			t.Fatal(err)
		}
	}
	seedFilterAppointment(t, h, "expected", "q", "2026-10-06T11:00:00Z", "normal", "phone", "scheduled", "2026-10-06T08:00:00Z")
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('prepared-room','prepared','2026-10-06T08:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	for _, permissions := range [][]string{{"queue.read", "visits.intake"}, {"queue.read", "clinical.read"}, {"visits.intake"}} {
		for offset, id := range []string{"not-started", "incomplete"} {
			data := receptionData(t, h, fmt.Sprintf("?status=arrived&preparation=needs_preparation&sort=queue&limit=1&offset=%d", offset), permissions...)
			rows := data["rows"].([]any)
			if len(rows) != 1 || rows[0].(map[string]any)["visitId"] != id {
				t.Fatal(permissions, offset, rows)
			}
			row := rows[0].(map[string]any)
			wantStatus := []string{"not_started", "incomplete"}[offset]
			if row["readiness"].(map[string]any)["preparationStatus"] != wantStatus {
				t.Fatal("wrong preparation state", row)
			}
			for _, field := range []string{"chiefComplaint", "observations", "requirements"} {
				if _, exposed := row[field]; exposed {
					t.Fatal("read filter exposed intake content", field, row)
				}
			}
			counts := data["counts"].(map[string]any)
			if counts["expected"] != float64(0) || counts["waiting"] != float64(2) || counts["inRoom"] != float64(0) || data["hasMore"] != (offset == 0) {
				t.Fatal("filter must precede counts and pagination", permissions, offset, data)
			}
			if data["room"].(map[string]any)["visitId"] != "prepared" {
				t.Fatal("occupied room must remain independent of preparation filter", data)
			}
		}
	}
}

func TestReceptionNeedsPreparationFilterRequiresPreparationReadPermission(t *testing.T) {
	h := setup(t)
	for _, permissions := range [][]string{{"queue.read"}, {"queue.manage"}, {"visits.manage"}, {"queue.read", "payments.record"}, {"queue.read", "clinical.write"}} {
		code, body := receptionGET(t, h, "?preparation=needs_preparation", permissions...)
		if code != 403 || body["error"].(map[string]any)["code"] != "forbidden" {
			t.Fatal("preparation filter accepted without existing read permission", permissions, code, body)
		}
	}
	code, body := receptionGET(t, h, "?status=arrived", "appointments.manage")
	if code != 403 || body["error"].(map[string]any)["code"] != "forbidden" {
		t.Fatal("arrived filter bypassed queue access", code, body)
	}
}

func TestReceptionAppointmentAggregateFiltersUseLinkedVisitStateBeforePagination(t *testing.T) {
	h := setup(t)
	for i, id := range []string{"expected", "not-started", "incomplete", "prepared"} {
		seedFilterAppointment(t, h, id, "p", fmt.Sprintf("2026-10-06T%02d:00:00Z", 9+i), "normal", "phone", "scheduled", "2026-10-06T08:00:00Z")
		if id == "expected" {
			continue
		}
		status := []string{"", "waiting", "in_room", "post_consultation"}[i]
		seedReceptionVisit(t, h, id, "p", status, "2026-10-06T08:00:00Z", i)
		seedConsultation(t, h, id, 0, false)
		complaint, observations := "", "{}"
		if id != "not-started" {
			complaint = "private symptom"
		}
		if id == "prepared" {
			observations = `{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}`
		}
		if _, err := h.db.Exec(`UPDATE visits SET appointment_id=?,requirements='["chiefComplaint","weight"]',chief_complaint=?,observations=? WHERE id=?`, id, complaint, observations, id); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		query, want string
	}{
		{"?status=arrived&sort=slot&limit=2", "[not-started incomplete]"},
		{"?status=arrived&sort=slot&limit=2&offset=2", "[prepared]"},
		{"?status=arrived&preparation=needs_preparation&sort=slot&limit=1", "[not-started]"},
		{"?status=arrived&preparation=needs_preparation&sort=slot&limit=1&offset=1", "[incomplete]"},
		{"?preparation=needs_preparation&sort=slot&limit=1&offset=2", "[]"},
	} {
		code, rows := appointmentFilterGET(t, h, tc.query, "appointments.manage", "visits.intake")
		if code != 200 || fmt.Sprint(appointmentIDs(rows)) != tc.want {
			t.Fatal("appointment filters must honor accepted aggregates", tc, code, rows)
		}
	}
	code, _ := appointmentFilterGET(t, h, "?preparation=needs_preparation", "appointments.manage")
	if code != 403 {
		t.Fatal("appointment aggregate bypassed preparation read access", code)
	}
}
