package operations

import (
	"fmt"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// Exercise real command response shapes, sidecar history, session rows, replay,
// and workday closure together rather than manufacturing timeline receipts.
func TestVisitEventTimelineRealBookingAttendanceAndRoomWorkflow(t *testing.T) {
	h := setup(t)
	enableNoonWorkday(t, h)
	if _, err := h.db.Exec(`UPDATE users SET name='Consultation doctor',name_en='Doctor English' WHERE id='s'; INSERT INTO users(id,portal,username,name,name_en,password_hash,permissions,created_at) VALUES('timeline-reception','staff','timeline-reception','Reception nurse','Nurse English','x','["*"]','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	reception := core.Actor{ID: "timeline-reception", Portal: "staff", Permissions: []string{"*"}}
	command := func(actor core.Actor, at, method, path, body, key string) map[string]any {
		t.Helper()
		setWorkdayClock(t, h, at)
		code, response := bookingCallAs(h, actor, method, path, body, key)
		if code != 200 {
			t.Fatalf("%s %s: status %d, %v", method, path, code, response)
		}
		return response["data"].(map[string]any)
	}
	doctor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
	booked := command(reception, "2026-10-06T09:00:00Z", "POST", "appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":"Original booking notes","chiefComplaint":"Original cough","paymentMode":"cash"}`, "workflow-book")
	bookingID := booked["id"].(string)
	update := `{"version":1,"startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":"Updated booking notes","chiefComplaint":"Reviewed cough","reason":"Parent clarified symptoms","paymentMode":"later"}`
	command(doctor, "2026-10-06T09:05:00Z", "PUT", "appointments/"+bookingID, update, "workflow-update")
	// Confirmed command replay must not become a second timeline edit.
	command(doctor, "2026-10-06T09:06:00Z", "PUT", "appointments/"+bookingID, update, "workflow-update")
	visit := command(reception, "2026-10-06T09:10:00Z", "POST", "visits", core.JSON(map[string]any{
		"patientId": "p", "appointmentId": bookingID, "appointmentVersion": 2,
		"observations": map[string]any{
			"weight":      map[string]any{"value": 15, "unit": "kg", "measuredAt": "2026-10-06T09:10:00Z"},
			"temperature": map[string]any{"value": 37, "unit": "°C", "measuredAt": "2026-10-06T09:10:00Z"},
		},
	}), "workflow-arrival")
	visitID := visit["id"].(string)
	command(reception, "2026-10-06T09:12:00Z", "POST", "visits/"+visitID+"/payment-choice", `{"version":1,"paymentMode":"cash"}`, "workflow-method")
	command(doctor, "2026-10-06T09:15:00Z", "POST", "visits/"+visitID+"/room-entry", `{"version":2}`, "workflow-entry")
	command(doctor, "2026-10-06T09:30:00Z", "POST", "visits/"+visitID+"/room-exit", `{"version":3,"status":"post_consultation"}`, "workflow-exit")
	command(doctor, "2026-10-06T09:31:00Z", "POST", "visits/"+visitID+"/room-exit", `{"version":3,"status":"post_consultation"}`, "workflow-exit")

	read := func() []map[string]any {
		t.Helper()
		code, response := h.call("staff", "GET", "visits/"+visitID+"/timeline?patientId=p&limit=50", "", "")
		if code != 200 {
			t.Fatal(code, response)
		}
		items := response["data"].([]any)
		events := make([]map[string]any, len(items))
		for index, item := range items {
			events[index] = item.(map[string]any)
		}
		return events
	}
	events := read()
	want := []struct{ action, at, actor, name string }{
		{"appointment.book", "2026-10-06T09:00:00Z", reception.ID, "Nurse English"},
		{"appointment.update", "2026-10-06T09:05:00Z", doctor.ID, "Doctor English"},
		{"visit.arrive", "2026-10-06T09:10:00Z", reception.ID, "Nurse English"},
		{"visit.payment_choice", "2026-10-06T09:12:00Z", reception.ID, "Nurse English"},
		{"visit.room_entry", "2026-10-06T09:15:00Z", doctor.ID, "Doctor English"},
		{"visit.room_exit", "2026-10-06T09:30:00Z", doctor.ID, "Doctor English"},
	}
	if len(events) != len(want) {
		t.Fatalf("expected one event per real command, without replay/session duplicates: %s", core.JSON(events))
	}
	seen := map[string]bool{}
	for index, expected := range want {
		event := events[index]
		if event["action"] != expected.action || event["occurredAt"] != expected.at || event["actorId"] != expected.actor || event["actorNameEn"] != expected.name || event["snapshotAvailable"] != true {
			t.Fatalf("event %d: expected %+v, got %s", index, expected, core.JSON(event))
		}
		id := fmt.Sprint(event["id"])
		if seen[id] {
			t.Fatal("duplicate event identity", id)
		}
		seen[id] = true
		if _, err := time.Parse(time.RFC3339Nano, event["occurredAt"].(string)); err != nil {
			t.Fatal("invalid event timestamp", event, err)
		}
	}
	original := events[0]["details"].(map[string]any)
	if original["notes"] != "Original booking notes" || original["chiefComplaint"] != "Original cough" || original["source"] != "phone" || original["visitType"] != "consult" || original["createdAt"] != "2026-10-06T09:00:00Z" || original["paymentMode"] != "cash" {
		t.Fatal("later commands replaced the original booking snapshot", original)
	}
	edit := events[1]
	if edit["reason"] != "Parent clarified symptoms" {
		t.Fatal("booking update lost the real history reason", edit)
	}
	changes := map[string]map[string]any{}
	for _, raw := range edit["changes"].([]any) {
		change := raw.(map[string]any)
		changes[change["field"].(string)] = change
	}
	for field, values := range map[string][2]string{
		"notes":          {"Original booking notes", "Updated booking notes"},
		"chiefComplaint": {"Original cough", "Reviewed cough"},
		"paymentMode":    {"cash", "later"},
	} {
		if changes[field]["before"] != values[0] || changes[field]["after"] != values[1] {
			t.Fatalf("real update %s diff: %#v", field, changes[field])
		}
	}
	if events[2]["details"].(map[string]any)["chiefComplaint"] != "Reviewed cough" || events[5]["details"].(map[string]any)["status"] != "post_consultation" {
		t.Fatal("attendance or room-exit response was projected incorrectly", events)
	}
	if events[2]["registrationOrigin"] != "booking" {
		t.Fatal("booked arrival lost its registration origin", events[2])
	}
	if edit["details"].(map[string]any)["createdAt"] != "2026-10-06T09:00:00Z" || events[2]["details"].(map[string]any)["createdAt"] != "2026-10-06T09:10:00Z" || events[3]["details"].(map[string]any)["createdAt"] != "2026-10-06T09:10:00Z" {
		t.Fatal("real receipts confused booking and registration creation", events)
	}
	methodChanges := events[3]["changes"].([]any)
	if len(methodChanges) != 1 || methodChanges[0].(map[string]any)["field"] != "paymentMode" || methodChanges[0].(map[string]any)["before"] != "later" || methodChanges[0].(map[string]any)["after"] != "cash" {
		t.Fatal("real payment-choice receipt lost historical transition", events[3])
	}

	// A normal workday read performs the real automatic lifecycle closure.
	setWorkdayClock(t, h, "2026-10-07T09:00:00Z")
	receptionData(t, h, "?attendedOnly=true", "*")
	closed := read()
	if len(closed) != len(want)+1 {
		t.Fatalf("closure duplicated earlier workflow events: %s", core.JSON(closed))
	}
	last := closed[len(closed)-1]
	if last["action"] != "workday_rollover" || last["actorId"] != "system" || last["occurredAt"] != "2026-10-07T09:00:00Z" || last["snapshotAvailable"] != true {
		t.Fatal("final event did not retain actual automatic closure", last)
	}
}
