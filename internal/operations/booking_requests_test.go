package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/workday"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// These fixtures exercise actual operations HTTP/transactions, with synthetic
// actors. Actual session/policy authorization is covered separately in app.
func bookingRequestHarness(t *testing.T) *harness {
	return bookingRequestHarnessWithPolicy(t, func(context.Context, *sql.Tx, string) (bool, error) { return true, nil })
}

func setupBeforeClinicOpening(t *testing.T) *harness {
	t.Helper()
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 5, 59, 0, 0, time.UTC) }
	return h
}

func registerBookingRequestService(h *harness, check func(context.Context, *sql.Tx, string) (bool, error)) {
	service := New(h.e)
	service.SetGuardianPolicyCheck(check)
	h.mux = http.NewServeMux()
	service.Register(h.mux, func(_ string, handler http.HandlerFunc) http.Handler { return handler })
}
func bookingRequestHarnessWithPolicy(t *testing.T, check func(context.Context, *sql.Tx, string) (bool, error)) *harness {
	h := setupBeforeClinicOpening(t)
	registerBookingRequestService(h, check)
	return h
}
func bookingCallAs(h *harness, actor core.Actor, method, path, body, key string) (int, map[string]any) {
	h.t.Helper()
	request := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	request = request.WithContext(core.WithActor(request.Context(), actor))
	request.Header.Set("Idempotency-Key", key)
	response := httptest.NewRecorder()
	h.mux.ServeHTTP(response, request)
	var result map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		h.t.Fatal(err)
	}
	return response.Code, result
}

// createBookingRequest sends a guardian's day request through the API, then
// pins it to an exact time, as requests stored before day-only requests are.
// Approval, quota and capacity tests keep reviewing that exact instant.
func createBookingRequest(t *testing.T, h *harness, patient, start, key string) map[string]any {
	t.Helper()
	instant, err := time.Parse(time.RFC3339, start)
	if err != nil {
		t.Fatal(err)
	}
	day := instant.In(workday.Location()).Format("2006-01-02")
	status, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"`+patient+`","day":"`+day+`","visitType":"consult","priority":"normal","chiefComplaint":"Cough for two days","notes":"Parent supplied"}`, key)
	if status != 200 {
		t.Fatalf("create request: %d %v", status, out)
	}
	request := out["data"].(map[string]any)
	if request["dayOnly"] != true {
		t.Fatalf("guardian request was not a day request: %v", request)
	}
	if _, err := h.db.Exec(`UPDATE booking_requests SET start_at=?,day_only=0 WHERE id=?`, core.Time(instant), request["id"]); err != nil {
		t.Fatal(err)
	}
	request["startAt"], request["dayOnly"] = core.Time(instant), false
	if request["status"] != "pending" {
		t.Fatalf("request confirmed prematurely: %v", request)
	}
	return request
}

func TestBookingRequestPendingDoesNotReserveSlotOrCapacity(t *testing.T) {
	h := bookingRequestHarness(t)
	setPortalLimits(t, h, `{"daily":1,"total":1}`)
	code, before := h.call("guardian", "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority=normal", "", "")
	if code != 200 || len(before["data"].([]any)) == 0 {
		t.Fatalf("initial slots: %d %v", code, before)
	}
	first := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request-one")
	second := createBookingRequest(t, h, "q", "2026-10-06T13:00:00+03:00", "request-two")
	if first["id"] == second["id"] {
		t.Fatal("two deliberate requests reused an identity")
	}
	var appointments, requests int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM booking_requests").Scan(&requests); err != nil {
		t.Fatal(err)
	}
	if appointments != 0 || requests != 2 {
		t.Fatalf("pending requests reserved: appointments=%d requests=%d", appointments, requests)
	}
	code, after := h.call("guardian", "GET", "appointments/slots?day=2026-10-06&visitType=consult&priority=normal", "", "")
	if code != 200 || len(after["data"].([]any)) != len(before["data"].([]any)) {
		t.Fatalf("pending requests changed slot capacity: %d %v", code, after)
	}
}

func TestStaffBookingRequestApprovalKeepsGuardianOriginWithoutQuotaGate(t *testing.T) {
	h := bookingRequestHarness(t)
	setPortalLimits(t, h, `{"daily":1,"total":1}`)
	first := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request-one")
	second := createBookingRequest(t, h, "q", "2026-10-07T14:00:00+03:00", "request-two")
	id := first["id"].(string)
	approved := h.post("booking-requests/"+id+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
	ap := approved["appointment"].(map[string]any)
	if approved["outcome"] != "approved" || ap["patientId"] != "p" || ap["source"] != "guardian" || ap["actorId"] != "g" {
		t.Fatalf("lost original guardian: %v", approved)
	}
	var visitNotes, requestNotes string
	if err := h.db.QueryRow(`SELECT a.notes,r.notes FROM booking_requests r JOIN appointments a ON a.id=r.appointment_id WHERE r.id=?`, id).Scan(&visitNotes, &requestNotes); err != nil {
		t.Fatal(err)
	}
	if visitNotes != "" || requestNotes != "Parent supplied" {
		t.Fatalf("approval notes: appointment=%q request=%q", visitNotes, requestNotes)
	}
	var audited, visits int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM audit WHERE actor_id='s' AND action='booking_request.approve' AND resource=?", id).Scan(&audited); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM visits").Scan(&visits); err != nil {
		t.Fatal(err)
	}
	if audited != 1 || visits != 0 {
		t.Fatalf("approval audit/arrival: audit=%d visits=%d", audited, visits)
	}
	code, out := h.call("staff", "POST", "booking-requests/"+second["id"].(string)+"/approve", `{"version":1}`, "over-quota")
	if code != 200 {
		t.Fatalf("staff approval was constrained by guardian quota: %d %v", code, out)
	}
	var state string
	if err := h.db.QueryRow("SELECT status FROM booking_requests WHERE id=?", second["id"]).Scan(&state); err != nil {
		t.Fatal(err)
	}
	if state != "approved" {
		t.Fatalf("approval did not update request: %s", state)
	}
}

func TestBookingRequestConcurrentApprovalOneReservation(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	id := request["id"].(string)
	results := make(chan int, 2)
	var wg sync.WaitGroup
	for _, key := range []string{"approve-one", "approve-two"} {
		wg.Add(1)
		go func(key string) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "booking-requests/"+id+"/approve", `{"version":1}`, key)
			results <- code
		}(key)
	}
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for code := range results {
		if code == 200 {
			wins++
		}
		if code == 409 {
			conflicts++
		}
	}
	var appointments int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments); err != nil {
		t.Fatal(err)
	}
	if wins != 1 || conflicts != 1 || appointments != 1 {
		t.Fatalf("approval race: wins=%d conflicts=%d appointments=%d", wins, conflicts, appointments)
	}
}

func TestLegacyGuardianBookingCannotBypassReview(t *testing.T) {
	h := setup(t)
	code, out := h.call("guardian", "POST", "appointments", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal"}`, "legacy-create")
	if code != 409 {
		t.Fatalf("legacy direct booking created a reservation: %d %v", code, out)
	}
	if out["error"].(map[string]any)["code"] != "booking_review_required" {
		t.Fatalf("wrong legacy closure: %v", out)
	}
	var count int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("legacy closure wrote %d appointments", count)
	}
}

func TestBookingRequestRechecksBindingPolicyBeforeReplay(t *testing.T) {
	for _, change := range []string{"binding revoked", "binding unverified", "guardian disabled", "guardian portal changed", "policy changed", "target binding cannot replace source"} {
		t.Run(change, func(t *testing.T) {
			policy := true
			h := bookingRequestHarnessWithPolicy(t, func(context.Context, *sql.Tx, string) (bool, error) { return policy, nil })
			request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
			id := request["id"].(string)
			path := "booking-requests/" + id + "/approve"
			h.post(path, `{"version":1}`, "approve", 200)
			h.post(path, `{"version":1}`, "approve", 200) // own version increment must permit replay
			query := ""
			switch change {
			case "binding revoked":
				query = "UPDATE bindings SET revoked_at='2026-10-06T09:05:00Z' WHERE id='b'"
			case "binding unverified":
				query = "UPDATE bindings SET verified_at='' WHERE id='b'"
			case "guardian disabled":
				query = "UPDATE users SET active=0 WHERE id='g'"
			case "guardian portal changed":
				query = "UPDATE users SET portal='staff' WHERE id='g'"
			case "policy changed":
				policy = false
			case "target binding cannot replace source":
				for _, statement := range []string{"UPDATE patients SET canonical_id='q' WHERE id='p'", "UPDATE bindings SET revoked_at='2026-10-06T09:05:00Z' WHERE id='b'", "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('target','g','q','parent','s','2026-10-06T09:00:00Z','target verified')"} {
					if _, err := h.db.Exec(statement); err != nil {
						t.Fatal(err)
					}
				}
			}
			if query != "" {
				if _, err := h.db.Exec(query); err != nil {
					t.Fatal(err)
				}
			}
			code, out := h.call("staff", "POST", path, `{"version":1}`, "approve")
			if code != 403 && code != 404 && code != 409 {
				t.Fatalf("lost original authority returned receipt: %d %v", code, out)
			}
			var count int
			if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count != 1 {
				t.Fatalf("replay changed booking count: %d", count)
			}
		})
	}
}

func TestBookingRequestApprovalNeedsClaimedAndStoredAND(t *testing.T) {
	for _, replay := range []bool{false, true} {
		for _, side := range []string{"claimed", "stored"} {
			for _, grant := range []string{"appointments.review", "appointments.manage"} {
				t.Run(fmt.Sprintf("replay=%t/%s/%s", replay, side, grant), func(t *testing.T) {
					h := bookingRequestHarness(t)
					request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
					path := "booking-requests/" + request["id"].(string) + "/approve"
					if replay {
						h.post(path, `{"version":1}`, "approve", 200)
					}
					actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
					if side == "claimed" {
						actor.Permissions = []string{grant}
					} else {
						if _, err := h.db.Exec("UPDATE users SET permissions=? WHERE id='s'", core.JSON([]string{grant})); err != nil {
							t.Fatal(err)
						}
					}
					code, out := bookingCallAs(h, actor, "POST", path, `{"version":1}`, "approve")
					if code != 403 {
						t.Fatalf("missing AND operand succeeded: %d %v", code, out)
					}
					var count int
					h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
					want := 0
					if replay {
						want = 1
					}
					if count != want {
						t.Fatalf("unauthorized count=%d want=%d", count, want)
					}
				})
			}
		}
	}
}

func TestBookingRequestApprovalPolicyCheckerFailsClosed(t *testing.T) {
	for _, kind := range []string{"nil", "false", "error"} {
		t.Run(kind, func(t *testing.T) {
			h := bookingRequestHarness(t)
			request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
			var check func(context.Context, *sql.Tx, string) (bool, error)
			if kind == "false" {
				check = func(context.Context, *sql.Tx, string) (bool, error) { return false, nil }
			}
			if kind == "error" {
				check = func(context.Context, *sql.Tx, string) (bool, error) { return false, fmt.Errorf("checker unavailable") }
			}
			registerBookingRequestService(h, check)
			code, out := h.call("staff", "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve")
			want := 403
			if kind == "error" {
				want = 500
			}
			if code != want {
				t.Fatalf("checker %s: %d %v", kind, code, out)
			}
			var count int
			h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
			if count != 0 {
				t.Fatalf("failed checker reserved %d", count)
			}
		})
	}
}

func TestStaffMayApproveExpiredPendingBookingRequest(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	id := request["id"].(string)
	start := time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC)
	h.e.Now = func() time.Time { return start }
	code, out := h.call("staff", "GET", "booking-requests/"+id, "", "")
	if code != 200 || out["data"].(map[string]any)["effectiveStatus"] != "pending" {
		t.Fatalf("exact start expired too soon: %d %v", code, out)
	}
	code, out = h.call("guardian", "GET", "booking-requests?status=history&limit=5", "", "")
	if code != 200 || out["data"].(map[string]any)["total"] != float64(0) {
		t.Fatalf("history included a pending request: %d %v", code, out)
	}
	h.e.Now = func() time.Time { return start.Add(time.Nanosecond) }
	var commands, audit, events int
	if err := h.db.QueryRow("SELECT (SELECT COUNT(*) FROM commands),(SELECT COUNT(*) FROM audit),(SELECT COUNT(*) FROM outbox)").Scan(&commands, &audit, &events); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("guardian", "GET", "booking-requests?status=expired&limit=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	list := out["data"].([]any)
	if len(list) != 1 || list[0].(map[string]any)["effectiveStatus"] != "expired" {
		t.Fatalf("expired filter lost pending row: %v", list)
	}
	for _, offset := range []string{"0", "5"} {
		code, out = h.call("guardian", "GET", "booking-requests?status=history&limit=5&offset="+offset, "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		history := out["data"].(map[string]any)
		rows := history["requests"].([]any)
		if history["total"] != float64(1) ||
			(offset == "0" && (len(rows) != 1 || rows[0].(map[string]any)["effectiveStatus"] != "expired")) ||
			(offset == "5" && len(rows) != 0) {
			t.Fatalf("unexpected history at offset %s: %v", offset, history)
		}
	}
	var c, a, e int
	h.db.QueryRow("SELECT (SELECT COUNT(*) FROM commands),(SELECT COUNT(*) FROM audit),(SELECT COUNT(*) FROM outbox)").Scan(&c, &a, &e)
	if c != commands || a != audit || e != events {
		t.Fatal("GET wrote expiry/audit/outbox")
	}
	var status string
	var version int
	h.db.QueryRow("SELECT status,version FROM booking_requests WHERE id=?", id).Scan(&status, &version)
	if status != "pending" || version != 1 {
		t.Fatalf("GET persisted expiry: %s %d", status, version)
	}
	body := `{"version":1,"startAt":"2026-10-07T13:00:00+03:00","reason":"Agreed alternative"}`
	result := h.post("booking-requests/"+id+"/approve", body, "expire", 200)["data"].(map[string]any)
	if result["outcome"] != "approved" || result["appointment"] == nil || result["request"].(map[string]any)["status"] != "approved" {
		t.Fatalf("staff could not approve expired pending request: %v", result)
	}
	h.post("booking-requests/"+id+"/approve", body, "expire", 200)
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
	if count != 1 {
		t.Fatalf("staff approval created %d appointments", count)
	}
}

func TestApprovedRequestCancellationReleasesAppointment(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	path := "booking-requests/" + request["id"].(string)
	receipt := h.post(path+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
	ap := receipt["appointment"].(map[string]any)
	code, out := h.call("guardian", "POST", "appointments/"+ap["id"].(string)+"/cancel", `{"version":1,"reason":"Parent cancelled"}`, "cancel")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("guardian", "GET", path, "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	current := out["data"].(map[string]any)
	if current["status"] != "approved" || current["appointmentStatus"] != "cancelled" {
		t.Fatalf("historical approval hid current cancellation: %v", current)
	}
	h.post(path+"/approve", `{"version":1}`, "approve", 200)
	var count int
	h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count)
	if count != 1 {
		t.Fatalf("approval replay rebooked: %d", count)
	}
}

func TestStaffBookingRequestApprovalAllowsOverlappingTime(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	h.post("appointments", `{"patientId":"q","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "other-booking", 200)
	code, out := h.call("staff", "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve")
	if code != 200 {
		t.Fatal(code, out)
	}
	var state string
	var version int
	h.db.QueryRow("SELECT status,version FROM booking_requests WHERE id=?", request["id"]).Scan(&state, &version)
	if state != "approved" || version != 2 {
		t.Fatalf("staff approval did not update request: %s %d", state, version)
	}
}

func TestBookingRequestAlternativeTimeNeedsAgreementReason(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	path := "booking-requests/" + request["id"].(string) + "/approve"
	code, out := h.call("staff", "POST", path, `{"version":1,"startAt":"2026-10-06T14:00:00+03:00"}`, "silent-move")
	if code != 400 || out["error"].(map[string]any)["code"] != "reason_required" {
		t.Fatalf("silent alternative accepted: %d %v", code, out)
	}
	result := h.post(path, `{"version":1,"startAt":"2026-10-06T14:00:00+03:00","reason":"Agreed with parent"}`, "agreed", 200)["data"].(map[string]any)
	if result["appointment"].(map[string]any)["startAt"] != "2026-10-06T11:00:00Z" || result["request"].(map[string]any)["startAt"] != "2026-10-06T10:00:00Z" {
		t.Fatalf("lost requested/confirmed distinction: %v", result)
	}
}

func TestGuardianSourceComplaintSurvivesIntakeEdit(t *testing.T) {
	for _, override := range []bool{false, true} {
		t.Run(fmt.Sprintf("staffOverride=%t", override), func(t *testing.T) {
			h := bookingRequestHarness(t)
			request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
			result := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
			ap := result["appointment"].(map[string]any)
			body := map[string]any{"patientId": "p", "appointmentId": ap["id"]}
			want := "Cough for two days"
			if override {
				body["chiefComplaint"] = "Staff reviewed complaint"
				want = "Staff reviewed complaint"
			}
			visit := h.post("visits", core.JSON(body), "arrive", 200)["data"].(map[string]any)
			id := visit["id"].(string)
			if visit["chiefComplaint"] != want {
				t.Fatalf("guardian/newer complaint not loaded: %v", visit)
			}
			var original, guardian, source string
			if err := h.db.QueryRow("SELECT original_complaint,guardian_id,request_id FROM visit_intake_sources WHERE visit_id=?", id).Scan(&original, &guardian, &source); err != nil {
				t.Fatal(err)
			}
			if original != "Cough for two days" || guardian != "g" || source != request["id"] {
				t.Fatalf("wrong original source: %s %s %s", original, guardian, source)
			}
			h.post("visits/"+id+"/observations", `{"version":1,"chiefComplaint":"Reviewed new complaint","observations":{},"reason":"Reviewed with parent"}`, "intake", 200)
			var history string
			h.db.QueryRow("SELECT observation_history FROM visits WHERE id=?", id).Scan(&history)
			var snapshots []map[string]any
			if err := json.Unmarshal([]byte(history), &snapshots); err != nil {
				t.Fatal(err)
			}
			if len(snapshots) != 1 || snapshots[0]["chiefComplaint"] != want {
				t.Fatalf("complaint edit lost history: %s", history)
			}
			h.db.QueryRow("SELECT original_complaint FROM visit_intake_sources WHERE visit_id=?", id).Scan(&original)
			if original != "Cough for two days" {
				t.Fatalf("staff edit rewrote submitted original: %s", original)
			}
		})
	}
}

func TestGuardianUpdatesOwnPendingBookingRequest(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "original")
	id := request["id"].(string)
	path := "booking-requests/" + id
	body := `{"version":1,"day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Updated complaint","notes":"Updated note"}`
	code, out := h.call("guardian", "PATCH", path, body, "edit")
	if code != 200 {
		t.Fatalf("edit: %d %v", code, out)
	}
	edited := out["data"].(map[string]any)
	if edited["id"] != id || edited["version"] != float64(2) || edited["status"] != "pending" || edited["notes"] != "Updated note" || edited["chiefComplaint"] != "Updated complaint" {
		t.Fatalf("updated request: %v", edited)
	}
	if code, _ := h.call("guardian", "PATCH", path, body, "edit"); code != 200 {
		t.Fatalf("retry: %d", code)
	}
	if code, _ := h.call("guardian", "PATCH", path, body, "stale-edit"); code != 409 {
		t.Fatalf("stale edit: %d", code)
	}
	if code, out := h.call("guardian", "POST", path+"/cancel", `{"version":2,"reason":"Changed plans"}`, "cancel-edited"); code != 200 {
		t.Fatalf("cancel: %d %v", code, out)
	}
	if code, _ := h.call("guardian", "PATCH", path, `{"version":3,"day":"2026-10-06","visitType":"consult","priority":"normal"}`, "edit-cancelled"); code != 409 {
		t.Fatalf("edit cancelled: %d", code)
	}
}

func TestBookingRequestRejectsSecondPendingRequestSameDay(t *testing.T) {
	h := bookingRequestHarness(t)
	body := func(patient, day string) string {
		return `{"patientId":"` + patient + `","day":"` + day + `","visitType":"consult","priority":"normal","chiefComplaint":"Cough","notes":""}`
	}
	first := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "first")
	code, out := h.call("guardian", "POST", "booking-requests", body("p", "2026-10-06"), "duplicate")
	if code != 409 || out["error"].(map[string]any)["code"] != "patient_booking_request_same_day" {
		t.Fatalf("duplicate same-day request: %d %v", code, out)
	}
	// Another day is still allowed.
	if code, out := h.call("guardian", "POST", "booking-requests", body("p", "2026-10-07"), "other-day"); code != 200 {
		t.Fatalf("other day: %d %v", code, out)
	}
	// Cancelling the first request frees its day.
	if _, err := h.db.Exec(`UPDATE booking_requests SET status='cancelled' WHERE id=?`, first["id"]); err != nil {
		t.Fatal(err)
	}
	if code, out := h.call("guardian", "POST", "booking-requests", body("p", "2026-10-06"), "after-cancel"); code != 200 {
		t.Fatalf("after cancel: %d %v", code, out)
	}
}

func TestBookingRequestRejectedWhenConfirmedBookingSameDay(t *testing.T) {
	h := bookingRequestHarness(t)
	body := func(day string) string {
		return `{"patientId":"p","day":"` + day + `","visitType":"consult","priority":"normal","chiefComplaint":"Cough","notes":""}`
	}
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "first")
	approved := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
	code, out := h.call("guardian", "POST", "booking-requests", body("2026-10-06"), "same-day")
	if code != 409 || out["error"].(map[string]any)["code"] != "patient_booking_same_day" {
		t.Fatalf("request beside confirmed booking: %d %v", code, out)
	}
	// Cancelling the confirmed booking frees its day.
	id := approved["appointment"].(map[string]any)["id"]
	if _, err := h.db.Exec(`UPDATE appointments SET status='cancelled' WHERE id=?`, id); err != nil {
		t.Fatal(err)
	}
	if code, out := h.call("guardian", "POST", "booking-requests", body("2026-10-06"), "after-cancel"); code != 200 {
		t.Fatalf("after cancel: %d %v", code, out)
	}
}

func TestReceptionBookingRejectedWhenRequestPendingSameDay(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", "2026-10-06"), "reception", "patient_booking_request_same_day")
	// Once the guardian cancels the request, reception may book that day.
	if _, err := h.db.Exec(`UPDATE booking_requests SET status='cancelled' WHERE id=?`, request["id"]); err != nil {
		t.Fatal(err)
	}
	h.post("appointments", patientBookingBody("p", "2026-10-06"), "after-cancel", 200)
}

func TestBookingRestoreRejectedWhenRequestPendingSameDay(t *testing.T) {
	h := bookingRequestHarness(t)
	booking := h.post("appointments", patientBookingBody("p", "2026-10-06"), "booking", 200)["data"].(map[string]any)
	id := booking["id"].(string)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel", 200)
	// The cancelled booking frees its day, and the guardian requests it.
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	requireBookingLimit(t, h, "POST", "appointments/"+id+"/restore", `{"version":2}`, "restore", "patient_booking_request_same_day")
	// Once the request is no longer pending, the booking may be restored.
	if _, err := h.db.Exec(`UPDATE booking_requests SET status='cancelled' WHERE id=?`, request["id"]); err != nil {
		t.Fatal(err)
	}
	h.post("appointments/"+id+"/restore", `{"version":2}`, "restore-after-cancel", 200)
}

func TestWalkInRejectedWhenRequestPendingToday(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	// The clinic has opened; the guardian's request for today is still pending.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	direct := `{"patientId":"p","visitType":"consult","priority":"normal"}`
	requireBookingLimit(t, h, "POST", "visits", direct, "walk-in", "patient_booking_request_same_day")
	if _, err := h.db.Exec(`UPDATE booking_requests SET status='cancelled' WHERE id=?`, request["id"]); err != nil {
		t.Fatal(err)
	}
	h.post("visits", direct, "after-cancel", 200)
}

func TestGuardianReadsOnlyTheBookingRulesForRequests(t *testing.T) {
	h := bookingRequestHarness(t)
	code, out := h.call("guardian", "GET", "booking-rules", "", "")
	rules, _ := out["data"].(map[string]any)
	if code != 200 || rules["requestsDisabled"] != false || rules["urgentDisabled"] != false {
		t.Fatal("guardian needs the default rules", code, out)
	}
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableBooking: true, DisableUrgent: true, RequireBookingComplaint: true, DisableSameDayBooking: true, MinAdvanceDays: 1, MaxAdvanceDays: 30, DisableCancellation: true})
	code, out = h.call("guardian", "GET", "booking-rules", "", "")
	rules, _ = out["data"].(map[string]any)
	if code != 200 || rules["requestsDisabled"] != true || rules["urgentDisabled"] != true || rules["complaintRequired"] != true ||
		rules["sameDayDisabled"] != true || rules["minAdvanceDays"] != float64(1) || rules["maxAdvanceDays"] != float64(30) {
		t.Fatal("guardian must see the request rules", code, out)
	}
	// Staff-only rules stay with the clinic.
	// The eighth key lists the result categories the request form offers.
	if _, ok := rules["investigationCategories"].([]any); !ok {
		t.Fatal("guardian needs the investigation categories", rules)
	}
	if _, leaked := rules["disableCancellation"]; leaked || len(rules) != 8 {
		t.Fatal("guardian rules must hold only request rules", rules)
	}
}

func TestStoppedBookingsStillAllowApprovingGuardianRequests(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableBooking: true})
	code, out := h.call("staff", "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve")
	if code != 200 || out["data"].(map[string]any)["outcome"] != "approved" {
		t.Fatal("a received guardian request must stay approvable", code, out)
	}
	// New reception bookings stay stopped.
	requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("q", "2026-10-08"), "new", "booking_disabled")
}

func TestGuardianBookingRequestHistoryReversesOrder(t *testing.T) {
	h := bookingRequestHarness(t)
	cancelRequest := func(start, key string) string {
		t.Helper()
		req := createBookingRequest(t, h, "p", start, key)
		id := req["id"].(string)
		code, out := h.call("guardian", "POST", "booking-requests/"+id+"/cancel", `{"version":1,"reason":"Changed plans"}`, key+"-cancel")
		if code != 200 {
			t.Fatalf("cancel %s: %d %v", id, code, out)
		}
		return id
	}
	r1 := cancelRequest("2026-10-06T13:00:00+03:00", "r1")
	r2 := cancelRequest("2026-10-07T13:00:00+03:00", "r2")
	r3 := cancelRequest("2026-10-08T13:00:00+03:00", "r3")
	r4 := cancelRequest("2026-10-08T13:00:00+03:00", "r4")
	r5 := cancelRequest("2026-10-09T13:00:00+03:00", "r5")
	r6Req := createBookingRequest(t, h, "p", "2026-10-10T13:00:00+03:00", "r6")
	r6 := r6Req["id"].(string)
	h.post("booking-requests/"+r6+"/approve", `{"version":1}`, "r6-approve", 200)

	pLate := createBookingRequest(t, h, "p", "2026-10-12T13:00:00+03:00", "pLate")["id"].(string)
	pEarly := createBookingRequest(t, h, "p", "2026-10-11T13:00:00+03:00", "pEarly")["id"].(string)

	sameDayFirst, sameDaySecond := r3, r4
	if r4 > r3 {
		sameDayFirst, sameDaySecond = r4, r3
	}
	requestIDs := func(items []any) []string {
		ids := make([]string, len(items))
		for i, item := range items {
			ids[i] = item.(map[string]any)["id"].(string)
		}
		return ids
	}

	code, out := h.call("guardian", "GET", "booking-requests?status=history&limit=5&offset=0", "", "")
	if code != 200 {
		t.Fatalf("history page 1: %d %v", code, out)
	}
	page1 := out["data"].(map[string]any)
	gotPage1 := requestIDs(page1["requests"].([]any))
	wantPage1 := []string{r6, r5, sameDayFirst, sameDaySecond, r2}
	if page1["total"] != float64(6) || !slices.Equal(gotPage1, wantPage1) {
		t.Fatalf("history page 1 = total %v ids %v, want total 6 ids %v", page1["total"], gotPage1, wantPage1)
	}

	code, out = h.call("guardian", "GET", "booking-requests?status=history&limit=5&offset=5", "", "")
	if code != 200 {
		t.Fatalf("history page 2: %d %v", code, out)
	}
	page2 := out["data"].(map[string]any)
	gotPage2 := requestIDs(page2["requests"].([]any))
	wantPage2 := []string{r1}
	if page2["total"] != float64(6) || !slices.Equal(gotPage2, wantPage2) {
		t.Fatalf("history page 2 = total %v ids %v, want total 6 ids %v", page2["total"], gotPage2, wantPage2)
	}

	code, out = h.call("guardian", "GET", "booking-requests?status=pending&limit=25", "", "")
	if code != 200 {
		t.Fatalf("pending requests: %d %v", code, out)
	}
	gotPending := requestIDs(out["data"].([]any))
	wantPending := []string{pEarly, pLate}
	if !slices.Equal(gotPending, wantPending) {
		t.Fatalf("pending order = %v, want %v", gotPending, wantPending)
	}
}
