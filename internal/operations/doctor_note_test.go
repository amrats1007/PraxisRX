package operations

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestDoctorNoteBookingAttendanceAndRegistrationLifecycle(t *testing.T) {
	h := setup(t)
	booked := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":"Organizational note","doctorNote":"First doctor note"}`, "book-note", 200)["data"].(map[string]any)
	id := booked["id"].(string)
	if booked["doctorNote"] != "First doctor note" || booked["notes"] != "Organizational note" {
		t.Fatal(booked)
	}
	update := fmt.Sprintf(`{"version":1,"startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":"Office note","doctorNote":"Reviewed note\nSecond line","reason":"Review"}`)
	code, out := h.call("staff", "PUT", "appointments/"+id, update, "update-note")
	if code != 200 || out["data"].(map[string]any)["doctorNote"] != "Reviewed note\nSecond line" {
		t.Fatal(code, out)
	}
	for _, path := range []string{"appointments?patientId=p", "appointments?day=2026-10-06&status=scheduled"} {
		code, out = h.call("staff", "GET", path, "", "")
		if code != 200 || out["data"].([]any)[0].(map[string]any)["doctorNote"] != "Reviewed note\nSecond line" {
			t.Fatal(path, code, out)
		}
	}
	code, out = h.call("guardian", "GET", "appointments?patientId=p", "", "")
	if code != 200 || strings.Contains(core.JSON(out), "doctorNote") || strings.Contains(core.JSON(out), "Reviewed note") {
		t.Fatal("staff note exposed to guardian", code, out)
	}
	visit := h.post("visits", core.JSON(map[string]any{"patientId": "p", "appointmentId": id, "appointmentVersion": 2}), "arrive-note", 200)["data"].(map[string]any)
	vid := visit["id"].(string)
	if visit["doctorNote"] != "Reviewed note\nSecond line" {
		t.Fatal("attendance lost note", visit)
	}
	check := func(want string) {
		t.Helper()
		code, out := h.call("staff", "GET", "visits?id="+vid, "", "")
		if code != 200 || out["data"].([]any)[0].(map[string]any)["doctorNote"] != want {
			t.Fatal(code, out)
		}
		rows := receptionData(t, h, "?attendedOnly=true", "queue.read")["rows"].([]any)
		if len(rows) != 1 || rows[0].(map[string]any)["doctorNote"] != want {
			t.Fatal("reception lost note", rows)
		}
		code, out = h.call("staff", "GET", "reception/visits/"+vid+"/preparation", "", "")
		if code != 200 || out["data"].(map[string]any)["visit"].(map[string]any)["doctorNote"] != want {
			t.Fatal("preparation lost note", code, out)
		}
	}
	check("Reviewed note\nSecond line")
	body := map[string]any{"version": 1, "visitType": "consult", "priority": "normal", "source": "phone", "notes": "Changed organizational note", "reason": "Update"}
	h.post("visits/"+vid+"/registration", core.JSON(body), "preserve-note", 200)
	check("Reviewed note\nSecond line")
	body["version"], body["doctorNote"] = 2, ""
	h.post("visits/"+vid+"/registration", core.JSON(body), "clear-note", 200)
	check("")
	body["version"], body["doctorNote"] = 3, "Final note"
	h.post("visits/"+vid+"/registration", core.JSON(body), "final-note", 200)
	h.post("visits/"+vid+"/registration", core.JSON(body), "final-note", 200)
	check("Final note")
}

func TestDoctorNoteDirectArrivalAndBookedOverride(t *testing.T) {
	for _, mode := range []string{"direct", "override", "clear"} {
		t.Run(mode, func(t *testing.T) {
			h := setup(t)
			body := map[string]any{"patientId": "p", "slotAt": "2026-10-06T13:00:00+03:00", "visitType": "consult", "priority": "normal", "doctorNote": "Visit note"}
			want := "Visit note"
			if mode != "direct" {
				ap := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","doctorNote":"Booked note"}`, "book", 200)["data"].(map[string]any)
				body["appointmentId"] = ap["id"]
				if mode == "clear" {
					body["doctorNote"] = ""
					want = ""
				}
			}
			visit := h.post("visits", core.JSON(body), "arrive", 200)["data"].(map[string]any)
			if visit["doctorNote"] != want {
				t.Fatal(visit)
			}
			if _, err := h.db.Exec(`UPDATE appointments SET notes='Separate office note' WHERE id=?`, visit["appointmentId"]); err != nil {
				t.Fatal(err)
			}
			code, out := h.call("staff", "GET", "visits?id="+visit["id"].(string), "", "")
			if code != 200 || out["data"].([]any)[0].(map[string]any)["doctorNote"] != want {
				t.Fatal(code, out)
			}
		})
	}
}

func TestDoctorNoteLengthValidationIsAtomic(t *testing.T) {
	h := setup(t)
	body := map[string]any{"patientId": "p", "startAt": "2026-10-06T13:00:00+03:00", "visitType": "consult", "priority": "normal", "source": "phone", "doctorNote": strings.Repeat("x", 10001)}
	h.post("appointments", core.JSON(body), "too-long-booking", 400)
	delete(body, "startAt")
	delete(body, "source")
	body["slotAt"] = "2026-10-06T13:00:00+03:00"
	h.post("visits", core.JSON(body), "too-long-arrival", 400)
	var n int
	if err := h.db.QueryRow(`SELECT (SELECT COUNT(*) FROM appointments)+(SELECT COUNT(*) FROM visits)`).Scan(&n); err != nil || n != 0 {
		t.Fatal(n, err)
	}
}

func TestDoctorNoteBookingEditPreservesOmittedValueAndSupportsClear(t *testing.T) {
	h := setup(t)
	ap := h.post("appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","doctorNote":"Keep this note"}`, "book", 200)["data"].(map[string]any)
	body := map[string]any{"version": 1, "startAt": "2026-10-06T13:00:00+03:00", "visitType": "consult", "priority": "normal", "source": "phone", "notes": "New office note"}
	id := ap["id"].(string)
	code, out := h.call("staff", "PUT", "appointments/"+id, core.JSON(body), "edit-old-client")
	if code != 200 || out["data"].(map[string]any)["doctorNote"] != "Keep this note" {
		t.Fatal(code, out)
	}
	body["version"], body["doctorNote"] = 2, ""
	code, out = h.call("staff", "PUT", "appointments/"+id, core.JSON(body), "clear-booking-note")
	if code != 200 || out["data"].(map[string]any)["doctorNote"] != "" {
		t.Fatal(code, out)
	}
	body["doctorNote"] = "Stale change"
	code, out = h.call("staff", "PUT", "appointments/"+id, core.JSON(body), "stale-note")
	if code != 409 {
		t.Fatal(code, out)
	}
	visit := h.post("visits", core.JSON(map[string]any{"patientId": "p", "appointmentId": id, "appointmentVersion": 3}), "arrive", 200)["data"].(map[string]any)
	if visit["doctorNote"] != "" {
		t.Fatal("clear did not survive attendance", visit)
	}
}

func TestDoctorNoteCanBeAddedByStaffDuringBookingRequestApproval(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	result := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1,"doctorNote":"Staff review note"}`, "approval", 200)["data"].(map[string]any)
	ap := result["appointment"].(map[string]any)
	if ap["doctorNote"] != "Staff review note" {
		t.Fatal(result)
	}
	visit := h.post("visits", core.JSON(map[string]any{"patientId": "p", "appointmentId": ap["id"]}), "arrival", 200)["data"].(map[string]any)
	if visit["doctorNote"] != "Staff review note" || visit["chiefComplaint"] != "Cough for two days" {
		t.Fatal(visit)
	}
	code, out := h.call("guardian", "GET", "booking-requests", "", "")
	if code != 200 || strings.Contains(core.JSON(out), "Staff review note") {
		t.Fatal("staff note exposed in request", code, out)
	}
}
