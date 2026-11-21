package operations

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func timelineSeed(t *testing.T, h *harness) {
	t.Helper()
	for _, q := range []string{
		`UPDATE users SET name='Timeline doctor',name_en='Doctor English' WHERE id='s'`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES('timeline-booking','p','2026-10-06T08:00:00Z','2026-10-06T08:20:00Z','consult','normal','phone','current notes',9000,'s','2026-10-05T08:00:00Z')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('timeline-visit','p','timeline-booking','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:05:00Z',1,'[]','2026-10-06T08:05:00Z')`,
		`INSERT INTO visit_registration_origins(visit_id,origin) VALUES('timeline-visit','booking')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
}

func timelineReceipt(t *testing.T, h *harness, key, actor, action, resource, at, body string) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES(?,?,?,?, 'hash',?,?)`, actor, key, action, resource, body, at); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES(?,?,?,?,?,'test')`, key, actor, action, resource, at); err != nil {
		t.Fatal(err)
	}
}

func timelineRead(t *testing.T, h *harness, query string, actor core.Actor) (int, []map[string]any, *httptest.ResponseRecorder) {
	t.Helper()
	r := httptest.NewRequest("GET", "/api/v1/staff/visits/timeline-visit/timeline"+query, nil)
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

func timelineDoctor() core.Actor {
	return core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.read"}}
}

func timelineAction(events []map[string]any, action string) []map[string]any {
	out := []map[string]any{}
	for _, event := range events {
		if event["action"] == action {
			out = append(out, event)
		}
	}
	return out
}

func TestVisitEventTimelineImmutableSnapshotsChangesAndRedaction(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	timelineReceipt(t, h, "book", "s", "appointment.book", "p", "2026-10-05T08:00:00Z", `{"id":"timeline-booking","patientId":"p","source":"phone","notes":"original notes","bookingDay":"2026-10-06","bookingOrder":3,"priceMinor":10000,"payment":{"amountMinor":10000},"version":1}`)
	timelineReceipt(t, h, "edit", "s", "appointment.update", "timeline-booking", "2026-10-05T09:00:00Z", `{"id":"timeline-booking","patientId":"p","source":"online","notes":"edited notes","bookingOrder":4,"version":2,"priceMinor":9000}`)
	if _, err := h.db.Exec(`INSERT INTO registry_history(id,patient_id,actor_id,created_at,body) VALUES('edit-history','p','s','2026-10-05T09:00:00.001Z', '{"action":"appointment_update","appointmentId":"timeline-booking","reason":"schedule correction","before":{"notes":"original notes","source":"phone","bookingOrder":3,"priceMinor":10000,"version":1},"after":{"notes":"edited notes","source":"online","bookingOrder":4,"priceMinor":9000,"version":2}}')`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "arrive", "s", "visit.arrive", "p", "2026-10-06T08:05:00Z", `{"id":"timeline-visit","patientId":"p","appointmentId":"timeline-booking","status":"waiting","source":"online","registration":{"source":"online","notes":"arrived notes"},"observations":{"weight":{"value":12,"unit":"kg"}},"paymentMode":"cash","version":1}`)
	code, events, w := timelineRead(t, h, "?patientId=p", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	if len(events) != 3 {
		t.Fatalf("deduplication: %#v", events)
	}
	if events[0]["action"] != "appointment.book" || events[0]["actorNameEn"] != "Doctor English" || events[0]["occurredAt"] != "2026-10-05T08:00:00Z" {
		t.Fatal(events)
	}
	if events[0]["details"].(map[string]any)["notes"] != "original notes" {
		t.Fatal(events[0])
	}
	edit := timelineAction(events, "appointment.update")[0]
	if edit["reason"] != "schedule correction" || len(edit["changes"].([]any)) != 3 {
		t.Fatal(edit)
	}
	for _, raw := range edit["changes"].([]any) {
		change := raw.(map[string]any)
		expected := map[string][2]any{"notes": {"original notes", "edited notes"}, "source": {"phone", "online"}, "bookingOrder": {float64(3), float64(4)}}[change["field"].(string)]
		if change["before"] != expected[0] || change["after"] != expected[1] {
			t.Fatal("inexact booking diff", change)
		}
	}
	if strings.Contains(w.Body.String(), "priceMinor") || strings.Contains(w.Body.String(), "amountMinor") || strings.Contains(w.Body.String(), `"payment":`) {
		t.Fatal("financial leak", w.Body.String())
	}
	if _, err := h.db.Exec(`UPDATE appointments SET notes='later mutation',source='later' WHERE id='timeline-booking'`); err != nil {
		t.Fatal(err)
	}
	_, later, _ := timelineRead(t, h, "", timelineDoctor())
	if later[0]["details"].(map[string]any)["notes"] != "original notes" {
		t.Fatal("creation snapshot changed", later)
	}
}

func TestVisitEventTimelinePreservesRegistrationTimesAndPaymentChoiceSnapshots(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	timelineReceipt(t, h, "method-book", "s", "appointment.book", "p", "2026-10-05T08:00:00Z", `{"id":"timeline-booking","patientId":"p","createdAt":"2026-10-05T08:00:00Z","paymentMode":"cash","transferType":"","version":1,"priceMinor":10000,"payment":{"amountMinor":10000}}`)
	timelineReceipt(t, h, "method-book-edit", "s", "appointment.update", "timeline-booking", "2026-10-05T09:00:00Z", `{"id":"timeline-booking","patientId":"p","createdAt":"2026-10-05T08:00:00Z","paymentMode":"later","transferType":"","version":2}`)
	timelineReceipt(t, h, "method-arrival", "s", "visit.arrive", "p", "2026-10-06T08:05:00Z", `{"id":"timeline-visit","patientId":"p","createdAt":"2026-10-06T08:05:00Z","paymentMode":"later","transferType":"","version":1}`)
	timelineReceipt(t, h, "method-choice", "s", "visit.payment_choice", "timeline-visit", "2026-10-06T08:06:00Z", `{"id":"timeline-visit","patientId":"p","createdAt":"2026-10-06T08:05:00Z","paymentMode":"cash","transferType":"","version":2,"payment":{"amountMinor":9000}}`)
	// A later mutable registration choice must never become an old snapshot.
	if _, err := h.db.Exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('timeline-booking','transfer','wallet')`); err != nil {
		t.Fatal(err)
	}
	code, events, w := timelineRead(t, h, "?patientId=p", timelineDoctor())
	if code != 200 || len(events) != 4 {
		t.Fatal(code, w.Body.String())
	}
	for i, event := range events {
		details := event["details"].(map[string]any)
		createdAt := "2026-10-05T08:00:00Z"
		if i >= 2 {
			createdAt = "2026-10-06T08:05:00Z"
		}
		if details["createdAt"] != createdAt || details["paymentMode"] != []string{"cash", "later", "later", "cash"}[i] || details["transferType"] != "" {
			t.Fatal("historical registration fields changed", event)
		}
	}
	for _, item := range []struct{ action, before, after string }{{"appointment.update", "cash", "later"}, {"visit.payment_choice", "later", "cash"}} {
		matched := timelineAction(events, item.action)
		if len(matched) != 1 {
			t.Fatal("missing method event", item, events)
		}
		changes := matched[0]["changes"].([]any)
		if len(changes) != 1 {
			t.Fatal("incorrect method changes", matched)
		}
		change := changes[0].(map[string]any)
		if change["field"] != "paymentMode" || change["before"] != item.before || change["after"] != item.after {
			t.Fatal(change)
		}
	}
	for _, blocked := range []string{"priceMinor", "amountMinor", `"payment":`, "wallet"} {
		if strings.Contains(w.Body.String(), blocked) {
			t.Fatal("unrelated current/financial data disclosed", blocked, w.Body.String())
		}
	}
}

func TestVisitEventTimelineRoomSessionsFinishAndStablePagination(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('first','timeline-visit','2026-10-06T08:10:00Z','s','2026-10-06T08:15:00Z','s'),('second','timeline-visit','2026-10-06T08:20:00Z','s','2026-10-06T08:25:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "first-entry", "s", "visit.room_entry", "timeline-visit", "2026-10-06T08:10:00Z", `{"id":"timeline-visit","status":"in_room"}`)
	timelineReceipt(t, h, "first-exit", "s", "visit.room_exit", "timeline-visit", "2026-10-06T08:15:00Z", `{"id":"timeline-visit","status":"waiting"}`)
	timelineReceipt(t, h, "finish", "s", "visit.finish", "timeline-visit", "2026-10-06T08:25:00Z", `{"id":"timeline-visit","status":"post_consultation"}`)
	for _, id := range []string{"record-b", "record-a"} {
		if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES(?,'p','timeline-visit','diagnosis','{}','s','2026-10-06T08:25:00Z')`, id); err != nil {
			t.Fatal(err)
		}
	}
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	if len(timelineAction(events, "visit.room_entry")) != 2 || len(timelineAction(events, "visit.room_exit")) != 1 || len(timelineAction(events, "visit.finish")) != 1 {
		t.Fatal("room dedup", events)
	}
	if len(timelineAction(events, "record.create")) != 2 {
		t.Fatal(events)
	}
	for i, event := range events {
		_, page, pw := timelineRead(t, h, "?limit=1&offset="+strconv.Itoa(i), timelineDoctor())
		if len(page) != 1 || page[0]["id"] != event["id"] || pw.Header().Get("X-Has-More") != map[bool]string{true: "true", false: "false"}[i < len(events)-1] {
			t.Fatal("unstable page", i, page, pw.Header())
		}
	}
}

func TestVisitEventTimelineLegacyDirectAndIsolation(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	if _, err := h.db.Exec(`UPDATE visit_registration_origins SET origin='direct' WHERE visit_id='timeline-visit'; UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "internal", "s", "appointment.book", "p", "2026-10-05T08:00:00Z", `{"id":"timeline-booking","notes":"internal booking"}`)
	timelineReceipt(t, h, "other-arrival", "s", "visit.arrive", "q", "2026-10-06T08:05:00Z", `{"id":"other-visit","patientId":"q","notes":"must not leak"}`)
	timelineReceipt(t, h, "other-record", "s", "record.create", "p", "2026-10-06T08:10:00Z", `{"id":"other-record","visitId":"other-visit","notes":"must not leak"}`)
	if _, err := h.db.Exec(`INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('old-cancel','s','visit.cancel','timeline-visit','2026-10-06T09:00:00Z','test')`); err != nil {
		t.Fatal(err)
	}
	code, events, w := timelineRead(t, h, "?patientId=q", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	if len(timelineAction(events, "appointment.book")) != 0 || strings.Contains(w.Body.String(), "must not leak") {
		t.Fatal(events)
	}
	arrivals := timelineAction(events, "visit.arrive")
	if len(arrivals) != 1 || arrivals[0]["snapshotAvailable"] != false || arrivals[0]["actorId"] != nil || arrivals[0]["details"] != nil {
		t.Fatal("legacy invented provenance", arrivals)
	}
	if arrivals[0]["registrationOrigin"] != "direct" {
		t.Fatal("direct registration must not be presented as a booking arrival", arrivals)
	}
	cancel := timelineAction(events, "visit.cancel")
	if len(cancel) != 1 || cancel[0]["snapshotAvailable"] != false || cancel[0]["actorId"] != "s" {
		t.Fatal(cancel)
	}
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,dob,gender,created_at) VALUES('unrelated','Other','2020-01-01','male','now')`); err != nil {
		t.Fatal(err)
	}
	code, _, _ = timelineRead(t, h, "?patientId=unrelated", timelineDoctor())
	if code != 404 {
		t.Fatal("other patient accepted", code)
	}
	for _, actor := range []core.Actor{{ID: "s", Portal: "staff", Permissions: []string{"visits.read", "patients.read"}}, {ID: "g", Portal: "guardian", Permissions: []string{"clinical.read"}}} {
		code, _, _ = timelineRead(t, h, "", actor)
		if code != 403 {
			t.Fatal("unauthorized timeline", code, actor)
		}
	}
}

func TestVisitEventTimelineDragReorderKeepsRegistrationSnapshot(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	if _, err := h.db.Exec(`UPDATE visit_registration_origins SET origin='direct' WHERE visit_id='timeline-visit'`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "direct-arrival", "s", "visit.arrive", "p", "2026-10-06T08:05:00Z", `{"id":"timeline-visit","patientId":"p","createdAt":"2026-10-06T08:05:00Z","arrivedAt":"2026-10-06T08:05:00Z","queueOrder":1,"version":1,"registration":{"source":"walk-in","notes":"registration notes"}}`)
	// A drag reorder answers with the bare visit row: no registration sidecar.
	timelineReceipt(t, h, "drag-reorder", "s", "visit.queue", "timeline-visit", "2026-10-06T08:20:00Z", `{"id":"timeline-visit","patientId":"p","createdAt":"2026-10-06T08:05:00Z","arrivedAt":"2026-10-06T08:05:00Z","queueOrder":2,"version":2}`)
	if _, err := h.db.Exec(`INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES('drag-history','p','{"action":"queue_override","visitId":"timeline-visit","oldQueueOrder":1,"queueOrder":2,"reason":"Drag and drop reorder","anchorVisitId":"other","anchorVersion":1,"placement":"after"}','s','2026-10-06T08:20:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, events, w := timelineRead(t, h, "?patientId=p", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	reorders := timelineAction(events, "visit.queue")
	if len(reorders) != 1 {
		t.Fatal("drag reorder must be one event", events)
	}
	reorder := reorders[0]
	details := reorder["details"].(map[string]any)
	if details["source"] != "walk-in" || details["notes"] != "registration notes" {
		t.Fatal("reorder snapshot lost unchanged registration fields", details)
	}
	if reorder["registrationOrigin"] != "direct" {
		t.Fatal("reorder of a direct registration must carry its origin", reorder)
	}
	if reorder["reason"] != nil {
		t.Fatal("drag reorders record no user reason", reorder)
	}
	changes := reorder["changes"].([]any)
	if len(changes) != 1 {
		t.Fatal("reorder must only change the queue position", changes)
	}
	change := changes[0].(map[string]any)
	if change["field"] != "queueOrder" || change["before"] != float64(1) || change["after"] != float64(2) {
		t.Fatal(change)
	}
}

func TestEmptyIntakeCannotBeSaved(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('empty-intake','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','2026-10-06T09:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	out := h.post("visits/empty-intake/observations", `{"version":1,"chiefComplaint":"  ","observations":{}}`, "empty-intake", 400)
	if !strings.Contains(strings.ToLower(fmt.Sprint(out)), "intake_empty") {
		t.Fatal("empty intake must be rejected as such", out)
	}
	h.post("visits/empty-intake/observations", `{"version":1,"chiefComplaint":"fever","observations":{}}`, "complaint-intake", 200)
}

func TestVisitEventTimelineGuardianApprovalAndSystemClosure(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	if _, err := h.db.Exec(`UPDATE appointments SET actor_id='g',source='guardian' WHERE id='timeline-booking'; INSERT INTO booking_requests(id,patient_id,guardian_id,start_at,visit_type,priority,notes,chief_complaint,status,appointment_id,reason,version,created_at,updated_at) VALUES('timeline-request','p','g','2026-10-06T08:00:00Z','consult','normal','','','approved','timeline-booking','',2,'2026-10-04T08:00:00Z','2026-10-05T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "approval", "s", "booking_request.approve", "timeline-request", "2026-10-05T08:00:00Z", `{"request":{"id":"timeline-request","patientId":"p","guardianId":"g"},"appointment":{"id":"timeline-booking","patientId":"p","actorId":"g","createdAt":"2026-10-05T08:00:00Z","source":"guardian","notes":"approved"},"outcome":"approved"}`)
	if _, err := h.db.Exec(`INSERT INTO clinic_workdays(id,day,starts_at,ends_at,next_day_at,definition,definition_version,created_at) VALUES('timeline-day','2026-10-06','2026-10-06T05:00:00Z','2026-10-06T20:00:00Z','2026-10-07T05:00:00Z','{}',1,'now'); INSERT INTO visit_lifecycle(visit_id,workday_id,lifecycle,closed_at,close_reason) VALUES('timeline-visit','timeline-day','closed','2026-10-07T05:00:00Z','workday_rollover')`); err != nil {
		t.Fatal(err)
	}
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	book := timelineAction(events, "appointment.book")
	approve := timelineAction(events, "booking_request.approve")
	if len(book) != 1 || book[0]["actorId"] != "g" || len(approve) != 1 || approve[0]["actorId"] != "s" {
		t.Fatal("guardian/approver confused", events)
	}
	closure := timelineAction(events, "workday_rollover")
	if len(closure) != 1 || closure[0]["actorId"] != "system" || closure[0]["occurredAt"] != "2026-10-07T05:00:00Z" {
		t.Fatal(closure)
	}
}

func TestVisitEventTimelinePrivateCorrectionsAndRecordCopy(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	timelineReceipt(t, h, "before-intake", "s", "visit.arrive", "p", "2026-10-06T08:05:00Z", `{"id":"timeline-visit","patientId":"p","chiefComplaint":"initial complaint","doctorNote":"initial doctor note","status":"waiting","version":1}`)
	timelineReceipt(t, h, "note-edit", "s", "visit.registration", "timeline-visit", "2026-10-06T08:06:00Z", `{"id":"timeline-visit","chiefComplaint":"initial complaint","doctorNote":"new doctor note","source":"online","status":"waiting","version":2}`)
	if _, err := h.db.Exec(`INSERT INTO registry_history(id,patient_id,actor_id,created_at,body) VALUES('note-history','p','s','2026-10-06T08:06:00.001Z','{"action":"visit_registration","visitId":"timeline-visit","before":{"registration":{"source":"phone"}},"after":{"source":"online","doctorNote":"new doctor note"}}')`); err != nil {
		t.Fatal(err)
	}
	timelineReceipt(t, h, "intake-edit", "s", "visit.observations", "timeline-visit", "2026-10-06T08:07:00Z", `{"id":"timeline-visit","chiefComplaint":"corrected complaint","observations":{"weight":{"value":15,"unit":"kg"}},"observationHistory":[{"chiefComplaint":"initial complaint","observations":{"weight":{"value":12,"unit":"kg"}},"actorId":"s","createdAt":"2026-10-06T08:07:00Z","reason":"correct measurement"}],"version":3}`)
	for _, query := range []string{
		`INSERT INTO records(id,patient_id,kind,body,created_by,created_at) VALUES('unlinked-source','p','diagnosis','{}','s','2026-10-05T08:00:00Z')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,source_id,created_by,created_at) VALUES('copied-record','p','timeline-visit','diagnosis','{}','unlinked-source','s','2026-10-06T08:08:00Z'),('amended-record','p','timeline-visit','diagnosis','{}','copied-record','s','2026-10-06T08:09:00Z')`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	registration := timelineAction(events, "visit.registration")[0]
	if registration["details"].(map[string]any)["chiefComplaint"] != "initial complaint" {
		t.Fatal("registry discarded private receipt fields", registration)
	}
	foundNote := false
	for _, raw := range registration["changes"].([]any) {
		change := raw.(map[string]any)
		if change["field"] == "doctorNote" && change["before"] == "initial doctor note" && change["after"] == "new doctor note" {
			foundNote = true
		}
	}
	if !foundNote {
		t.Fatal("missing proven doctor-note change", registration)
	}
	intake := timelineAction(events, "visit.observations")[0]
	if intake["reason"] != "correct measurement" || len(intake["changes"].([]any)) != 2 {
		t.Fatal("missing correction evidence", intake)
	}
	if len(timelineAction(events, "record.create")) != 1 || len(timelineAction(events, "record.amend")) != 1 {
		t.Fatal("copy mistaken for amendment", events)
	}
}

func TestVisitEventTimelineEqualInstantsPreserveCommandAndRoomOrder(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	stamp := "2026-10-06T08:10:00Z"
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('z-session','timeline-visit',?,'s',?,'s'),('a-session','timeline-visit',?,'s',?,'s')`, stamp, stamp, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	for _, operation := range [][3]string{{"z-entry", "visit.room_entry", "in_room"}, {"y-exit", "visit.room_exit", "waiting"}, {"b-entry", "visit.room_entry", "in_room"}, {"a-finish", "visit.finish", "post_consultation"}} {
		timelineReceipt(t, h, operation[0], "s", operation[1], "timeline-visit", stamp, `{"id":"timeline-visit","status":"`+operation[2]+`"}`)
	}
	for _, query := range []string{
		`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('z-original','p','timeline-visit','diagnosis','{}','s','2026-10-06T08:10:00Z')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,source_id,created_by,created_at) VALUES('a-amendment','p','timeline-visit','diagnosis','{}','z-original','s','2026-10-06T08:10:00Z')`,
		`UPDATE visits SET observation_history='[{"observations":{},"chiefComplaint":"first","actorId":"s","createdAt":"2026-10-06T08:09:00Z","reason":"first correction"},{"observations":{},"chiefComplaint":"second","actorId":"s","createdAt":"2026-10-06T08:09:00Z","reason":"second correction"}]' WHERE id='timeline-visit'`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	actual := []string{}
	for _, event := range events {
		if event["occurredAt"] == stamp && strings.HasPrefix(event["action"].(string), "visit.") {
			actual = append(actual, event["action"].(string))
		}
	}
	if strings.Join(actual, ",") != "visit.room_entry,visit.room_exit,visit.room_entry,visit.finish" {
		t.Fatal("same instant causal order lost", events)
	}
	corrections := timelineAction(events, "visit.observations")
	if len(corrections) != 2 || corrections[0]["reason"] != "first correction" || corrections[1]["reason"] != "second correction" {
		t.Fatal("same-time correction evidence collapsed", corrections)
	}
	positions := map[string]int{}
	for i, event := range events {
		if record, ok := event["recordId"].(string); ok {
			positions[record] = i
		}
	}
	if positions["z-original"] >= positions["a-amendment"] {
		t.Fatal("amendment shown before source", events)
	}
}

func TestVisitEventTimelineRolloverExitPrecedesClosureAtBoundary(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	for _, query := range []string{
		`INSERT INTO clinic_workdays(id,day,starts_at,ends_at,next_day_at,definition,definition_version,created_at) VALUES('rollover-day','2026-10-06','2026-10-06T05:00:00Z','2026-10-06T20:00:00Z','2026-10-07T05:00:00Z','{}',1,'now')`,
		`INSERT INTO visit_lifecycle(visit_id,workday_id,lifecycle,closed_at,close_reason) VALUES('timeline-visit','rollover-day','closed','2026-10-07T05:00:00Z','workday_rollover')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at) VALUES('rollover-session','timeline-visit','2026-10-06T20:00:00Z','s','2026-10-07T05:00:00Z')`,
		`INSERT INTO room_session_closures(session_id,reason,executed_at) VALUES('rollover-session','workday_rollover','2026-10-07T09:00:00Z')`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	if len(events) < 2 || events[len(events)-2]["action"] != "visit.room_exit" || events[len(events)-1]["action"] != "workday_rollover" || events[len(events)-2]["actorId"] != "system" {
		t.Fatal("closed before automatic room exit", events)
	}
}

func TestVisitEventTimelineRapidRegistrationUsesMatchingSnapshot(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	stamp := "2026-10-06T08:06:00Z"
	timelineReceipt(t, h, "z-first-registration", "s", "visit.registration", "timeline-visit", stamp, `{"id":"timeline-visit","source":"phone","doctorNote":"first note","version":2}`)
	timelineReceipt(t, h, "a-second-registration", "s", "visit.registration", "timeline-visit", stamp, `{"id":"timeline-visit","source":"online","doctorNote":"second note","version":3}`)
	for _, body := range []string{
		`{"action":"visit_registration","visitId":"timeline-visit","reason":"first change","before":{"registration":{"source":"walk-in"}},"after":{"source":"phone","doctorNote":"first note"}}`,
		`{"action":"visit_registration","visitId":"timeline-visit","reason":"second change","before":{"registration":{"source":"phone"}},"after":{"source":"online","doctorNote":"second note"}}`,
	} {
		if _, err := h.db.Exec(`INSERT INTO registry_history(id,patient_id,actor_id,created_at,body) VALUES(?,'p','s','2026-10-06T08:06:00.001Z',?)`, core.ID(), body); err != nil {
			t.Fatal(err)
		}
	}
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	registrations := timelineAction(events, "visit.registration")
	if len(registrations) != 2 || registrations[0]["reason"] != "first change" || registrations[1]["reason"] != "second change" || registrations[0]["details"].(map[string]any)["doctorNote"] != "first note" || registrations[1]["details"].(map[string]any)["doctorNote"] != "second note" {
		t.Fatal("rapid update attached to wrong receipt", registrations)
	}
}

func TestVisitEventTimelineMissingReceiptDoesNotInventPrivateBeforeValue(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	timelineReceipt(t, h, "original-private", "s", "appointment.book", "p", "2026-10-05T08:00:00Z", `{"id":"timeline-booking","chiefComplaint":"original complaint","version":1}`)
	timelineReceipt(t, h, "later-private", "s", "appointment.update", "timeline-booking", "2026-10-05T09:00:00Z", `{"id":"timeline-booking","chiefComplaint":"latest complaint","version":3}`)
	code, events, w := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, w.Body.String())
	}
	edit := timelineAction(events, "appointment.update")[0]
	if edit["changes"] != nil || edit["details"].(map[string]any)["chiefComplaint"] != "latest complaint" {
		t.Fatal("invented missing intermediate value", edit)
	}
}
