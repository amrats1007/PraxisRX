package operations

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func appointmentTimelineRead(t *testing.T, h *harness, id, query string, actor core.Actor) (int, []map[string]any, *httptest.ResponseRecorder) {
	t.Helper()
	r := httptest.NewRequest("GET", "/api/v1/staff/appointments/"+id+"/timeline"+query, nil)
	r = r.WithContext(core.WithActor(r.Context(), actor))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var envelope struct {
		Data []map[string]any `json:"data"`
	}
	if w.Code == 200 && json.Unmarshal(w.Body.Bytes(), &envelope) != nil {
		t.Fatal(w.Body.String())
	}
	return w.Code, envelope.Data, w
}

func TestAppointmentEventTimelineBeforeAttendanceUsesBookingSnapshots(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	if _, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES('pending-booking','p','2026-11-02T08:00:00Z','','consult','normal','phone','current notes',9000,'s','2026-11-01T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "pending-create", "s", "appointment.book", "p", "2026-11-01T08:00:00Z", `{"id":"pending-booking","patientId":"p","notes":"original booking","bookingDay":"2026-11-02","priceMinor":10000,"version":1}`)
	timelineReceipt(t, h, "pending-edit", "s", "appointment.update", "pending-booking", "2026-11-01T09:00:00Z", `{"id":"pending-booking","patientId":"p","notes":"updated booking","bookingDay":"2026-11-03","priceMinor":9000,"version":2}`)
	timelineReceipt(t, h, "unrelated", "s", "appointment.book", "p", "2026-11-01T10:00:00Z", `{"id":"other-booking","patientId":"p","notes":"must not leak"}`)
	if _, err := h.db.Exec(`INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('empty-audit','s','booking_request.approve','','2026-11-01T10:00:00Z','test'); INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES('empty-visit-reference','p','{"action":"appointment_update","visitId":"","appointmentId":"other-booking","after":{"notes":"must not leak"}}','s','2026-11-01T10:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, events, w := appointmentTimelineRead(t, h, "pending-booking", "?patientId=p", timelineDoctor())
	if code != 200 || len(events) != 2 {
		t.Fatal(code, w.Body.String())
	}
	if events[0]["action"] != "appointment.book" || events[0]["actorNameEn"] != "Doctor English" || events[0]["details"].(map[string]any)["notes"] != "original booking" {
		t.Fatal(events)
	}
	if events[1]["action"] != "appointment.update" || len(events[1]["changes"].([]any)) != 2 {
		t.Fatal(events)
	}
	for _, event := range events {
		if strings.HasPrefix(event["action"].(string), "visit.") || strings.HasPrefix(event["action"].(string), "record.") {
			t.Fatal("invented visit evidence", events)
		}
	}
	if strings.Contains(w.Body.String(), "priceMinor") || strings.Contains(w.Body.String(), "must not leak") || strings.Contains(w.Body.String(), "current notes") {
		t.Fatal("projection leak", w.Body.String())
	}
	code, page, pw := appointmentTimelineRead(t, h, "pending-booking", "?limit=1&offset=1", timelineDoctor())
	if code != 200 || len(page) != 1 || page[0]["id"] != events[1]["id"] || pw.Header().Get("X-Has-More") != "false" {
		t.Fatal(code, page, pw.Header())
	}
}

func TestAppointmentEventTimelineLegacyCanonicalScopeAndLinkedVisitIsolation(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'; INSERT INTO patients(id,name,created_at) VALUES('unrelated-timeline-patient','Unrelated','now')`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "linked-arrival", "s", "visit.arrive", "p", "2026-10-06T08:05:00Z", `{"id":"timeline-visit","patientId":"p","notes":"clinical visit only"}`)
	code, events, w := appointmentTimelineRead(t, h, "timeline-booking", "?patientId=q", timelineDoctor())
	if code != 200 || len(events) != 1 || events[0]["action"] != "appointment.book" || events[0]["snapshotAvailable"] != false || events[0]["details"] != nil || events[0]["actorId"] != "s" {
		t.Fatal(code, w.Body.String())
	}
	if code, _, _ = appointmentTimelineRead(t, h, "timeline-booking", "?patientId=unrelated-timeline-patient", timelineDoctor()); code != 404 {
		t.Fatal("unrelated patient admitted", code)
	}
	for _, actor := range []core.Actor{{ID: "s", Portal: "staff", Permissions: []string{"appointments.read"}}, {ID: "g", Portal: "guardian", Permissions: []string{"clinical.read"}}} {
		if code, _, _ = appointmentTimelineRead(t, h, "timeline-booking", "", actor); code != 403 {
			t.Fatal("nonclinical booking timeline admitted", code)
		}
	}
	if code, _, _ = appointmentTimelineRead(t, h, "missing-booking", "", timelineDoctor()); code != 404 {
		t.Fatal(code)
	}
}
