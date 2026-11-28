package operations

import (
	"fmt"
	"strings"
	"sync"
	"testing"
)

func updateBody(version int, start string) string {
	return fmt.Sprintf(`{"version":%d,"startAt":%q,"visitType":"consult","priority":"normal","source":"edited","notes":"note","reason":"reschedule"}`, version, start)
}
func TestStaffAppointmentUpdateBypassesCalendarAndKeepsOrigin(t *testing.T) {
	h := setupBeforeClinicOpening(t)
	setDailyLimits(t, h, `[{"day":2,"normal":1}]`)
	if _, err := h.db.Exec("UPDATE settings SET value=json_set(value,'$.opens','09:00') WHERE key='schedule'"); err != nil {
		t.Fatal(err)
	}
	code, out := portalRequestReservation(h, `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "guardian-book")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	code, out = h.call("staff", "PUT", "appointments/"+id, updateBody(1, "2026-10-06T14:00:00+03:00"), "edit")
	if code != 200 {
		t.Fatal(code, out)
	}
	row := out["data"].(map[string]any)
	if row["actorId"] != "g" || row["source"] != "guardian" || row["version"] != float64(2) || row["notes"] != "note" {
		t.Fatal(row)
	}
	booking(t, h, "q", "2026-10-07T10:00:00Z", "other")
	code, out = h.call("staff", "PUT", "appointments/"+id, updateBody(2, "2026-10-07T13:00:00+03:00"), "overlap")
	if code != 200 {
		t.Fatal(code, out)
	}
	setDailyLimits(t, h, `[{"day":3,"normal":1}]`)
	code, out = h.call("staff", "PUT", "appointments/"+id, updateBody(3, "2026-10-07T14:00:00+03:00"), "capacity")
	if code != 200 {
		t.Fatal(code, out)
	}
	var start string
	var version int
	h.db.QueryRow(`SELECT start_at,version FROM appointments WHERE id=?`, id).Scan(&start, &version)
	if start != "2026-10-07T11:00:00Z" || version != 4 {
		t.Fatal(start, version)
	}
	noAttendance(t, h)
}
func TestAppointmentUpdateMergedSourceAndPortalQuota(t *testing.T) {
	h := setupBeforeClinicOpening(t)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.portalLimits',json('{"daily":1,"total":1}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	code, out := portalRequestReservation(h, `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "guardian")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	body := updateBody(1, "2026-10-06T14:00:00+03:00")
	code, out = h.call("staff", "PUT", "appointments/"+id, body, "edit")
	if code != 200 {
		t.Fatal(code, out)
	}
	row := out["data"].(map[string]any)
	if row["actorId"] != "g" || row["patientId"] != "p" || row["source"] != "guardian" {
		t.Fatal(row)
	}
	code, out = h.call("staff", "PUT", "appointments/"+id, body, "edit")
	if code != 200 || out["data"].(map[string]any)["version"] != float64(2) {
		t.Fatal("replay", code, out)
	}
	expectGuardianSlotsForBooking(t, h, `{"patientId":"p","startAt":"2026-10-07T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, 409)
	var n int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&n)
	if n != 1 {
		t.Fatal(n)
	}
	var actor string
	h.db.QueryRow(`SELECT actor_id FROM audit WHERE action='appointment.update'`).Scan(&actor)
	if actor != "s" {
		t.Fatal(actor)
	}
}
func TestMergedStaffAndGuardianBookingsKeepIdentityScopesAfterCancellation(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "staff-source")
	var patient string
	h.db.QueryRow(`SELECT patient_id FROM appointments WHERE id=?`, id).Scan(&patient)
	if patient != "q" {
		t.Fatal(patient)
	}
	// A cancelled reservation releases the canonical family for a new date.
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Reschedule through guardian"}`, "cancel-source", 200)
	code, out := portalRequestReservation(h, `{"patientId":"p","startAt":"2026-10-07T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "bound-source")
	if code != 200 || out["data"].(map[string]any)["patientId"] != "p" {
		t.Fatal(code, out)
	}
	code, _ = portalRequestReservation(h, `{"patientId":"q","startAt":"2026-10-08T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "unbound-root")
	if code != 404 {
		t.Fatal("guardian root scope expanded", code)
	}
}
func TestAppointmentUpdateRejectsOversizedSourceWithoutMutation(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	body := strings.Replace(updateBody(1, "2026-10-06T14:00:00+03:00"), `"source":"edited"`, `"source":"`+strings.Repeat("س", 101)+`"`, 1)
	code, out := h.call("staff", "PUT", "appointments/"+id, body, "long")
	if code != 400 {
		t.Fatal(code, out)
	}
	var version int
	h.db.QueryRow(`SELECT version FROM appointments WHERE id=?`, id).Scan(&version)
	if version != 1 {
		t.Fatal(version)
	}
}
func TestStaffAppointmentUpdateRetainsGuardianOriginWithoutPortalQuotaGate(t *testing.T) {
	h := setupBeforeClinicOpening(t)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.portalLimits',json('{"daily":1,"total":1}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	code, out := portalRequestReservation(h, `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "guardian")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	setDailyLimits(t, h, `[{"day":2,"normal":0}]`)
	body := strings.TrimSuffix(updateBody(1, "2026-10-06T14:00:00+03:00"), "}") + `,"capacityOverride":true}`
	code, out = h.call("staff", "PUT", "appointments/"+id, body, "staff-override")
	if code != 200 {
		t.Fatal("command staff must authorize override", code, out)
	}
	row := out["data"].(map[string]any)
	if row["actorId"] != "g" || row["source"] != "guardian" || row["patientId"] != "p" {
		t.Fatal(row)
	}
	// Reconfigure the portal ceiling without changing this reservation's origin.
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.portalLimits',json('{"daily":0,"total":1}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	body = strings.TrimSuffix(updateBody(2, "2026-10-06T15:00:00+03:00"), "}") + `,"capacityOverride":true}`
	code, out = h.call("staff", "PUT", "appointments/"+id, body, "portal-full")
	if code != 200 {
		t.Fatal("staff edit was constrained by guardian portal quota", code, out)
	}
	code, out = portalRequestReservation(h, `{"patientId":"p","startAt":"2026-10-07T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","capacityOverride":true}`, "guardian-override")
	if code != 400 || out["error"].(map[string]any)["code"] != "invalid_input" {
		t.Fatal("guardian override accepted by request contract", code, out)
	}
}
func TestAppointmentUpdateConcurrentOneWinner(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code, _ := h.call("staff", "PUT", "appointments/"+id, updateBody(1, fmt.Sprintf("2026-10-06T%d:00:00+03:00", 14+i)), fmt.Sprint("edit", i))
			statuses <- code
		}(i)
	}
	wg.Wait()
	close(statuses)
	wins, conflicts := 0, 0
	for code := range statuses {
		if code == 200 {
			wins++
		}
		if code == 409 {
			conflicts++
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatal(wins, conflicts)
	}
}
func TestAppointmentUpdateWithoutReasonPreservesAuditAndRejectsAttendance(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	code, _ := h.call("staff", "PUT", "appointments/"+id, `{"version":1,"startAt":"2026-10-06T14:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "no-reason")
	if code != 200 {
		t.Fatal(code)
	}
	var reason, actor string
	var before, after int
	if err := h.db.QueryRow(`SELECT json_extract(body,'$.reason'),actor_id,json_extract(body,'$.before.version'),json_extract(body,'$.after.version') FROM registry_history WHERE json_extract(body,'$.action')='appointment_update'`).Scan(&reason, &actor, &before, &after); err != nil || reason != "" || actor != "s" || before != 1 || after != 2 {
		t.Fatal("Missing or fabricated update history", reason, actor, before, after, err)
	}
	arrival(t, h, "p", id, "arrive")
	code, out := h.call("staff", "PUT", "appointments/"+id, updateBody(3, "2026-10-06T14:00:00+03:00"), "attended")
	if code != 409 || out["error"].(map[string]any)["code"] != "appointment_already_attended" {
		t.Fatal(code, out)
	}
}
