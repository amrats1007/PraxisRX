package operations

import (
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

const complaintBookingBody = `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":"Call before visit","chiefComplaint":"Cough for two days"}`

func TestStaffBookingComplaintPersistsWithoutAttendanceAndCarriesOnArrival(t *testing.T) {
	for _, override := range []bool{false, true} {
		t.Run(fmt.Sprintf("override=%t", override), func(t *testing.T) {
			h := setup(t)
			booked := h.post("appointments", complaintBookingBody, "book", 200)["data"].(map[string]any)
			id := booked["id"].(string)
			if booked["chiefComplaint"] != "Cough for two days" || booked["notes"] != "Call before visit" {
				t.Fatal("booking complaint was not stored separately", booked)
			}
			noAttendance(t, h)
			if rows := receptionData(t, h, "?attendedOnly=true", "queue.read")["rows"].([]any); len(rows) != 0 {
				t.Fatal("booking entered waiting before attendance", rows)
			}
			code, out := h.call("staff", "GET", "appointments?day=2026-10-06&status=scheduled", "", "")
			if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["chiefComplaint"] != "Cough for two days" {
				t.Fatal("saved booking complaint not available to intake staff", code, out)
			}
			body := map[string]any{"patientId": "p", "appointmentId": id, "appointmentVersion": 1}
			want := "Cough for two days"
			if override {
				want = "Reviewed complaint at attendance"
				body["chiefComplaint"] = want
			}
			visit := h.post("visits", core.JSON(body), "arrive", 200)["data"].(map[string]any)
			if visit["chiefComplaint"] != want || visit["status"] != "waiting" {
				t.Fatal("attendance lost complaint or did not enter waiting", visit)
			}
			rows := receptionData(t, h, "?attendedOnly=true", "queue.read")["rows"].([]any)
			if len(rows) != 1 || rows[0].(map[string]any)["visitId"] != visit["id"] {
				t.Fatal("registered visit did not appear in waiting", rows)
			}
			code, out = h.call("staff", "GET", "appointments?day=2026-10-06&status=scheduled", "", "")
			if code != 200 || len(out["data"].([]any)) != 0 {
				t.Fatal("attended appointment remained in active bookings", code, out)
			}
			h.post("visits", core.JSON(body), "arrive", 200)
			var count int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&count); err != nil || count != 1 {
				t.Fatal("attendance replay duplicated visit", count, err)
			}
		})
	}
}

func TestBookingComplaintIsPrivateOnListAndConfirmedReplay(t *testing.T) {
	h := setup(t)
	h.post("appointments", complaintBookingBody, "book", 200)
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"appointments.manage"}}
	if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(actor.Permissions)); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"appointments?patientId=p", "appointments?day=2026-10-06&status=scheduled"} {
		code, out := bookingCallAs(h, actor, "GET", query, "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		for _, item := range out["data"].([]any) {
			if _, present := item.(map[string]any)["chiefComplaint"]; present {
				t.Fatal("clinical complaint leaked to booking-only staff", out)
			}
		}
	}
	code, out := bookingCallAs(h, actor, "POST", "appointments", complaintBookingBody, "book")
	if code != 200 {
		t.Fatal("confirmed replay should survive intake permission reduction", code, out)
	}
	if _, present := out["data"].(map[string]any)["chiefComplaint"]; present {
		t.Fatal("cached clinical complaint leaked after permission reduction", out)
	}
	actor.Permissions = []string{"queue.manage"}
	if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(actor.Permissions)); err != nil {
		t.Fatal(err)
	}
	id := out["data"].(map[string]any)["id"].(string)
	code, out = bookingCallAs(h, actor, "POST", "visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "arrive")
	if code != 200 {
		t.Fatal("queue operator could not carry historical complaint", code, out)
	}
	assertReceptionMutationProjected(t, out)
	var complaint string
	if err := h.db.QueryRow(`SELECT chief_complaint FROM visits`).Scan(&complaint); err != nil || complaint != "Cough for two days" {
		t.Fatal("queue-only attendance lost saved complaint", complaint, err)
	}
}

func TestBookingComplaintWriteRequiresClaimedAndStoredIntakeAuthority(t *testing.T) {
	for _, rights := range []string{"neither", "claimed only", "stored only", "read only"} {
		t.Run(rights, func(t *testing.T) {
			h := setup(t)
			claimed, stored := []string{"appointments.manage"}, []string{"appointments.manage"}
			if rights == "claimed only" {
				claimed = append(claimed, "visits.intake")
			}
			if rights == "stored only" {
				stored = append(stored, "visits.intake")
			}
			if rights == "read only" {
				claimed = append(claimed, "clinical.read")
				stored = append(stored, "clinical.read")
			}
			if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(stored)); err != nil {
				t.Fatal(err)
			}
			code, out := bookingCallAs(h, core.Actor{ID: "s", Portal: "staff", Permissions: claimed}, "POST", "appointments", complaintBookingBody, "denied")
			if code != 403 {
				t.Fatal("missing clinical write permission accepted", code, out)
			}
			var count int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count); err != nil || count != 0 {
				t.Fatal("denied complaint write left appointment behind", count, err)
			}
		})
	}
}

func TestBookingComplaintUpdatePreservesOmittedValueAndClearsExplicitEmpty(t *testing.T) {
	h := setup(t)
	id := h.post("appointments", complaintBookingBody, "book", 200)["data"].(map[string]any)["id"].(string)
	path := "appointments/" + id
	for _, step := range []struct{ body, key, want string }{
		{updateBody(1, "2026-10-06T14:00:00+03:00"), "omit", "Cough for two days"},
		{strings.TrimSuffix(updateBody(2, "2026-10-06T15:00:00+03:00"), "}") + `,"chiefComplaint":"Updated complaint"}`, "change", "Updated complaint"},
		{strings.TrimSuffix(updateBody(3, "2026-10-06T16:00:00+03:00"), "}") + `,"chiefComplaint":""}`, "clear", ""},
	} {
		code, out := h.call("staff", "PUT", path, step.body, step.key)
		if code != 200 || out["data"].(map[string]any)["chiefComplaint"] != step.want {
			t.Fatal("update complaint contract failed", code, out, step.want)
		}
		code, out = h.call("staff", "PUT", path, step.body, step.key)
		if code != 200 || out["data"].(map[string]any)["chiefComplaint"] != step.want {
			t.Fatal("update replay changed complaint", code, out)
		}
	}
	noAttendance(t, h)
	var history string
	if err := h.db.QueryRow(`SELECT body FROM registry_history WHERE json_extract(body,'$.action')='appointment_update' ORDER BY rowid DESC LIMIT 1`).Scan(&history); err != nil || strings.Contains(history, "chiefComplaint") {
		t.Fatal("clinical complaint entered operational registry history", history, err)
	}
}

func TestStaffBookingComplaintRevisionTakesPrecedenceOverGuardianSource(t *testing.T) {
	for _, complaint := range []string{"Staff reviewed complaint", ""} {
		t.Run(fmt.Sprintf("complaint=%q", complaint), func(t *testing.T) {
			h := bookingRequestHarness(t)
			request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
			approved := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
			id := approved["appointment"].(map[string]any)["id"].(string)
			body := strings.TrimSuffix(updateBody(1, "2026-10-06T14:00:00+03:00"), "}") + `,"chiefComplaint":` + core.JSON(complaint) + `}`
			code, out := h.call("staff", "PUT", "appointments/"+id, body, "revise")
			if code != 200 {
				t.Fatal(code, out)
			}
			visit := h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "arrive", 200)["data"].(map[string]any)
			if visit["chiefComplaint"] != complaint {
				t.Fatal("staff revision replaced with earlier guardian complaint", visit)
			}
			var original string
			if err := h.db.QueryRow(`SELECT original_complaint FROM visit_intake_sources WHERE visit_id=?`, visit["id"]).Scan(&original); err != nil || original != "Cough for two days" {
				t.Fatal("original guardian provenance changed", original, err)
			}
		})
	}
}

func TestGuardianBookingComplaintSurvivesUntouchedScheduleEdit(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	approved := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
	id := approved["appointment"].(map[string]any)["id"].(string)
	code, out := h.call("staff", "GET", "appointments?day=2026-10-06&status=scheduled", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
	complaint := out["data"].([]any)[0].(map[string]any)["chiefComplaint"]
	if complaint != "Cough for two days" {
		t.Fatal("edit would seed an empty complaint instead of original guardian intake", out)
	}
	// The UI sends the displayed, unchanged complaint with its schedule edit.
	body := strings.TrimSuffix(updateBody(1, "2026-10-06T14:00:00+03:00"), "}") + `,"chiefComplaint":` + core.JSON(complaint) + `}`
	code, out = h.call("staff", "PUT", "appointments/"+id, body, "schedule-edit")
	if code != 200 {
		t.Fatal(code, out)
	}
	visit := h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "arrive", 200)["data"].(map[string]any)
	if visit["chiefComplaint"] != "Cough for two days" {
		t.Fatal("untouched scheduling edit cleared original complaint", visit)
	}
}
