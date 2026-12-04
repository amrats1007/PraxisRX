package operations

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func seedReceptionFollowup(t *testing.T, h *harness, id, patient, source, status, date string) {
	t.Helper()
	body := core.JSON(map[string]any{"type": "consult", "typeNameAr": "كشف", "typeNameEn": "Consult", "targetDate": date, "diagnosis": "private clinical text"})
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,kind,body,source_id,status,created_by,created_at) VALUES(?,?,'followup',?,?,?,?, '2026-10-06T09:00:00Z')`, id, patient, body, nullable(source), status, "s"); err != nil {
		t.Fatal(err)
	}
}

func followupActorCall(h *harness, actor core.Actor, method, path, body, key string) (int, map[string]any) {
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), actor))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

func TestReceptionFollowupsAppearImmediatelyAndExposeOnlyBookingDetails(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "old", "p", "", "saved", "2026-10-07")
	seedReceptionFollowup(t, h, "latest", "p", "old", "saved", "2026-10-08")
	seedReceptionFollowup(t, h, "overdue", "q", "", "saved", "2026-10-01")
	seedReceptionFollowup(t, h, "invalid", "p", "", "saved", "2026-02-30")
	code, out := h.call("staff", "GET", "reception/followups?status=pending&limit=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	entries := out["data"].([]any)
	if len(entries) != 1 || entries[0].(map[string]any)["id"] != "overdue" {
		t.Fatal("overdue follow-up was omitted or invalid saved record leaked", out)
	}
	code, out = h.call("staff", "GET", "reception/followups?status=pending&offset=1&limit=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	row := out["data"].([]any)[0].(map[string]any)
	if row["id"] != "latest" || row["rootRecordId"] != "old" || row["requestedDate"] != "2026-10-08" || row["source"] != "doctor_followup" || row["bookingStatus"] != "pending" {
		t.Fatal(row)
	}
	for _, key := range []string{"body", "diagnosis", "instructions", "restricted", "observations"} {
		if _, ok := row[key]; ok {
			t.Fatal("clinical contents exposed", key, row)
		}
	}
	code, out = h.call("staff", "GET", "reception/followups?status=pending&day=2026-10-08&search=Child", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal("filters must precede pagination", code, out)
	}
	var appointments int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&appointments)
	if appointments != 0 {
		t.Fatal("reading follow-ups booked an appointment")
	}
}

func TestReceptionUndatedFollowupsRemainBookable(t *testing.T) {
	for name, body := range map[string]string{
		"omitted":    `{"type":"consult"}`,
		"empty":      `{"type":"consult","targetDate":""}`,
		"null":       `{"type":"consult","targetDate":null}`,
		"whitespace": `{"type":"consult","targetDate":"  "}`,
	} {
		t.Run(name, func(t *testing.T) {
			h := setup(t)
			seedReceptionFollowup(t, h, "undated", "p", "", "saved", "")
			if _, err := h.db.Exec(`UPDATE records SET body=? WHERE id='undated'`, body); err != nil {
				t.Fatal(err)
			}
			seedReceptionFollowup(t, h, "dated", "q", "", "saved", "2026-10-07")
			seedReceptionFollowup(t, h, "invalid", "p", "", "saved", "2026-02-30")
			code, out := h.call("staff", "GET", "reception/followups?source=doctor_followup&status=pending&limit=1", "", "")
			if code != 200 {
				t.Fatal(code, out)
			}
			rows := out["data"].([]any)
			if len(rows) != 1 || rows[0].(map[string]any)["id"] != "undated" || rows[0].(map[string]any)["requestedDate"] != "" {
				t.Fatal("undated follow-up missing or given a synthetic requested date", out)
			}
			code, out = h.call("staff", "GET", "reception/followups?source=doctor_followup&status=pending&offset=1", "", "")
			if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "dated" {
				t.Fatal("invalid date leaked or pagination lost a request", code, out)
			}
			code, out = h.call("staff", "GET", "reception/followups?source=doctor_followup&day=2026-10-07", "", "")
			if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "dated" {
				t.Fatal("date filter incorrectly included an undated follow-up", code, out)
			}
			h.post("appointments", `{"patientId":"p","day":"2026-10-08","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"undated","followupRecordVersion":1}`, "book-undated", 200)
			code, out = h.call("staff", "GET", "reception/followups?source=doctor_followup&status=booked", "", "")
			if code != 200 || len(out["data"].([]any)) != 1 {
				t.Fatal(code, out)
			}
			row := out["data"].([]any)[0].(map[string]any)
			if row["requestedDate"] != "" || row["bookingDay"] != "2026-10-08" || row["followupChanged"] != false {
				t.Fatal(row)
			}
			var original, requested string
			if err := h.db.QueryRow(`SELECT r.body,l.requested_date FROM records r JOIN appointment_followup_requests l ON l.record_id=r.id WHERE r.id='undated'`).Scan(&original, &requested); err != nil {
				t.Fatal(err)
			}
			if original != body || requested != "" {
				t.Fatal("booking rewrote the doctor's requested date", original, requested)
			}
		})
	}
}

func TestReceptionRequestSourcesShareFiltersAndPaginationWithoutBooking(t *testing.T) {
	h := bookingRequestHarness(t)
	seedReceptionFollowup(t, h, "doctor-request", "p", "", "saved", "2026-10-07")
	guardian := createBookingRequest(t, h, "p", "2026-10-07T13:00:00+03:00", "guardian-request")
	other := createBookingRequest(t, h, "p", "2026-10-08T13:00:00+03:00", "other-day")
	// This UTC date belongs to October 7 in Cairo, including after midnight.
	if _, err := h.db.Exec(`UPDATE booking_requests SET start_at='2026-10-06T22:30:00Z',day_only=1 WHERE id=?`, guardian["id"]); err != nil {
		t.Fatal(err)
	}
	read := func(query string) []any {
		t.Helper()
		code, out := h.call("staff", "GET", "reception/followups?includeGuardian=true&"+query, "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		return out["data"].([]any)
	}
	first := read("status=pending&day=2026-10-07&limit=1")
	if len(first) != 1 || first[0].(map[string]any)["source"] != "guardian_portal" {
		t.Fatal("guardian request missing from combined first page", first)
	}
	row := first[0].(map[string]any)
	original := row["guardianRequest"].(map[string]any)
	if original["id"] != guardian["id"] || original["patientId"] != "p" || original["guardianId"] != "g" || original["version"] != float64(1) || original["startAt"] != "2026-10-06T22:30:00Z" {
		t.Fatal("guardian review lost its original identity or version", original)
	}
	// The review dialog opens from this row: it must tell a day request from
	// a timed one exactly as the request detail does.
	code, detail := h.call("staff", "GET", "booking-requests/"+guardian["id"].(string), "", "")
	if code != 200 {
		t.Fatal(code, detail)
	}
	want := detail["data"].(map[string]any)
	if original["dayOnly"] != true || original["dayOnly"] != want["dayOnly"] || original["canonicalPatientNumber"] != want["canonicalPatientNumber"] {
		t.Fatal("guardian review row differs from the request detail", original, want)
	}
	if other := read("status=pending&day=2026-10-08")[0].(map[string]any)["guardianRequest"].(map[string]any); other["dayOnly"] != false {
		t.Fatal("timed request read as a day request", other)
	}
	second := read("status=pending&day=2026-10-07&limit=1&offset=1")
	if len(second) != 1 || second[0].(map[string]any)["source"] != "doctor_followup" || second[0].(map[string]any)["id"] != "doctor-request" {
		t.Fatal("sources were paginated separately", second)
	}
	if len(read("status=pending&day=2026-10-07&limit=1&offset=2")) != 0 || len(read("status=pending&day=2026-10-08")) != 1 || len(read("status=pending&search=does-not-exist")) != 0 {
		t.Fatal("combined date/search filters did not precede pagination")
	}
	filtered := read("status=pending&source=guardian_portal&limit=1&offset=1")
	if len(filtered) != 1 || filtered[0].(map[string]any)["id"] != other["id"] || filtered[0].(map[string]any)["source"] != "guardian_portal" {
		t.Fatal("source filter did not precede pagination", filtered)
	}
	filtered = read("status=pending&source=doctor_followup")
	if len(filtered) != 1 || filtered[0].(map[string]any)["id"] != "doctor-request" {
		t.Fatal("doctor source filter mixed request origins", filtered)
	}
	if len(read("status=pending&source=all")) != 3 {
		t.Fatal("all sources omitted a request")
	}
	if code, out := h.call("staff", "GET", "reception/followups?includeGuardian=true&source=phone", "", ""); code != 400 {
		t.Fatal("invalid request source accepted", code, out)
	}
	var count int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count); err != nil || count != 0 {
		t.Fatal("reading the sources created an appointment", count, err)
	}
	h.post("booking-requests/"+other["id"].(string)+"/approve", `{"version":1}`, "approve-other", 200)
	booked := read("status=booked")
	if len(booked) != 1 || booked[0].(map[string]any)["source"] != "guardian_portal" || booked[0].(map[string]any)["appointmentId"] == "" {
		t.Fatal("approved guardian request lost its source or booking", booked)
	}
	bookedRow := booked[0].(map[string]any)
	if bookedRow["appointmentActionable"] != true {
		t.Fatal("scheduled guardian booking should be actionable", bookedRow)
	}
	appointmentID := bookedRow["appointmentId"].(string)
	h.post("appointments/"+appointmentID+"/cancel", `{"version":1,"reason":"Guardian requested cancellation"}`, "cancel-approved", 200)
	cancelled := read("status=booked&source=guardian_portal")
	if len(cancelled) != 1 || cancelled[0].(map[string]any)["appointmentActionable"] != false || cancelled[0].(map[string]any)["appointmentStatus"] != "cancelled" {
		t.Fatal("cancelled guardian request should remain visible without actions", cancelled)
	}
	if reason := cancelled[0].(map[string]any)["appointmentCancellationReason"]; reason != "Guardian requested cancellation" {
		t.Fatal("cancelled guardian booking lost its cancellation reason", reason)
	}
}

func TestReceptionGuardianSourcesRequireCurrentGuardianRequestReadAuthority(t *testing.T) {
	h := bookingRequestHarness(t)
	seedReceptionFollowup(t, h, "doctor-request", "p", "", "saved", "2026-10-07")
	createBookingRequest(t, h, "p", "2026-10-07T13:00:00+03:00", "guardian-request")
	if _, err := h.db.Exec(`UPDATE users SET permissions='["appointments.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"appointments.read"}}
	code, out := followupActorCall(h, actor, "GET", "reception/followups?includeGuardian=true", "", "")
	if code != 200 || len(out["data"].([]any)) != 2 {
		t.Fatal("read-only booking authority cannot inspect both sources", code, out)
	}
	if _, err := h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, out = followupActorCall(h, actor, "GET", "reception/followups?includeGuardian=true", "", "")
	if code != 403 {
		t.Fatal("revoked read authority exposed request sources", code, out)
	}
}

func TestReceptionFollowupReadDoesNotRequireClinicalReadAndChecksStoredAuthority(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
	h.db.Exec(`UPDATE users SET permissions='["appointments.read"]' WHERE id='s'`)
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"appointments.read"}}
	code, out := followupActorCall(h, actor, "GET", "reception/followups", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
	actor.Permissions = []string{"patients.read", "clinical.read"}
	code, _ = followupActorCall(h, actor, "GET", "reception/followups", "", "")
	if code != 403 {
		t.Fatal("unrelated read grants admitted", code)
	}
	actor.Permissions = []string{"appointments.read"}
	h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`)
	code, _ = followupActorCall(h, actor, "GET", "reception/followups", "", "")
	if code != 403 {
		t.Fatal("revoked authority retained", code)
	}
	code, _ = h.call("guardian", "GET", "reception/followups", "", "")
	if code != 404 {
		t.Fatal("guardian can access staff follow-ups", code)
	}
}

func TestReceptionFollowupBookingIsAtomicVersionedAndCannotBeDuplicated(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
	input := func(patient, id string, version int) string {
		return core.JSON(map[string]any{"patientId": patient, "day": "2026-10-07", "visitType": "consult", "priority": "normal", "source": "doctor-followup", "followupRecordId": id, "followupRecordVersion": version})
	}
	h.post("appointments", input("q", "f", 1), "wrong-patient", 400)
	h.post("appointments", input("p", "f", 99), "stale", 409)
	var n int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&n)
	if n != 0 {
		t.Fatal("failed follow-up booking left an appointment", n)
	}
	saved := h.post("appointments", input("p", "f", 1), "followup-book", 200)["data"].(map[string]any)
	replay := h.post("appointments", input("p", "f", 1), "followup-book", 200)["data"].(map[string]any)
	if saved["id"] != replay["id"] {
		t.Fatal("idempotent replay duplicated booking")
	}
	h.post("appointments", input("p", "f", 1), "duplicate", 409)
	_, out := h.call("staff", "GET", "reception/followups?status=booked", "", "")
	row := out["data"].([]any)[0].(map[string]any)
	if row["appointmentId"] != saved["id"] || row["bookingDay"] != "2026-10-07" || row["appointmentActionable"] != true {
		t.Fatal(out)
	}
	h.db.QueryRow(`SELECT COUNT(*) FROM appointment_followup_requests`).Scan(&n)
	if n != 1 {
		t.Fatal("missing or duplicate linkage", n)
	}
	var original string
	h.db.QueryRow(`SELECT body FROM records WHERE id='f'`).Scan(&original)
	if !strings.Contains(original, "private clinical text") {
		t.Fatal("booking modified clinical follow-up")
	}
	h.db.Exec(`UPDATE records SET status='saved',version=version+1 WHERE id='f'`)
	_, out = h.call("staff", "GET", "reception/followups?status=booked", "", "")
	if out["data"].([]any)[0].(map[string]any)["followupChanged"] != false {
		t.Fatal("a version change alone was reported as a changed booking request", out)
	}
	// A later doctor correction is shown, but still points to the existing booking.
	seedReceptionFollowup(t, h, "revision", "p", "f", "saved", "2026-10-09")
	_, out = h.call("staff", "GET", "reception/followups?status=booked", "", "")
	row = out["data"].([]any)[0].(map[string]any)
	if row["id"] != "revision" || row["followupChanged"] != true {
		t.Fatal("doctor revision lost existing reservation", row)
	}
	h.post("appointments", input("p", "revision", 1), "duplicate-revision", 409)
	id := saved["id"].(string)
	code, detail := h.call("staff", "GET", "appointments?appointmentId="+id, "", "")
	if code != 200 || len(detail["data"].([]any)) != 1 || detail["data"].([]any)[0].(map[string]any)["id"] != id {
		t.Fatal("linked booking lookup failed", code, detail)
	}
	if _, err := h.db.Exec(`UPDATE appointments SET arrived_at='2026-10-07T10:00:00Z' WHERE id=?`, id); err != nil {
		t.Fatal(err)
	}
	_, out = h.call("staff", "GET", "reception/followups?status=booked", "", "")
	if out["data"].([]any)[0].(map[string]any)["appointmentActionable"] != false {
		t.Fatal("follow-up offered booking actions after attendance", out)
	}
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Family requested cancellation"}`, "cancel-attended", 409)
	if _, err := h.db.Exec(`UPDATE appointments SET arrived_at=NULL WHERE id=?`, id); err != nil {
		t.Fatal(err)
	}
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Family requested cancellation"}`, "cancel", 200)
	_, out = h.call("staff", "GET", "reception/followups?status=pending", "", "")
	if len(out["data"].([]any)) != 1 {
		t.Fatal("the doctor's changed follow-up was not pending after its old booking was cancelled", out)
	}
	second := h.post("appointments", input("p", "revision", 1), "rebook", 200)["data"].(map[string]any)
	if second["id"] == id {
		t.Fatal("rebooking overwrote historical booking")
	}
	h.post("appointments/"+id+"/restore", `{"version":2}`, "restore-duplicate", 409)
}

// A cancelled follow-up booking is treated like a guardian's: the request stays
// booked, marked cancelled, and is live again only when the booking is restored.
func TestReceptionFollowupStaysBookedAfterItsBookingIsCancelled(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
	input := `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"f","followupRecordVersion":1}`
	id := h.post("appointments", input, "book", 200)["data"].(map[string]any)["id"].(string)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Family requested cancellation"}`, "cancel", 200)
	check := func(requestID, status string, actionable bool, cancellationReason string) {
		t.Helper()
		for _, query := range []string{"", "&source=doctor_followup&includeGuardian=true"} {
			if code, out := h.call("staff", "GET", "reception/followups?status=pending"+query, "", ""); code != 200 || len(out["data"].([]any)) != 0 {
				t.Fatal("booked follow-up listed as pending", code, out)
			}
			for _, filter := range []string{"booked", "all"} {
				code, out := h.call("staff", "GET", "reception/followups?status="+filter+query, "", "")
				if code != 200 || len(out["data"].([]any)) != 1 {
					t.Fatal(filter, code, out)
				}
				row := out["data"].([]any)[0].(map[string]any)
				if row["id"] != requestID || row["bookingStatus"] != "booked" || row["appointmentId"] != id || row["appointmentStatus"] != status || row["appointmentActionable"] != actionable || row["followupChanged"] != false {
					t.Fatal(filter, row)
				}
				if row["appointmentCancellationReason"] != cancellationReason {
					t.Fatal("unexpected appointment cancellation reason", filter, row)
				}
			}
		}
	}
	check("f", "cancelled", false, "Family requested cancellation")
	h.post("appointments", input, "rebook", 409)
	// Saving the same date and visit type again is not a new booking request.
	seedReceptionFollowup(t, h, "same", "p", "f", "saved", "2026-10-07")
	check("same", "cancelled", false, "Family requested cancellation")
	h.post("appointments/"+id+"/restore", `{"version":2}`, "restore", 200)
	check("same", "scheduled", true, "")
}

func TestReceptionFollowupConcurrentBookingKeepsOneReservation(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
	input := `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"f","followupRecordVersion":1}`
	var group sync.WaitGroup
	results := make(chan int, 2)
	for _, key := range []string{"first-receptionist", "second-receptionist"} {
		group.Add(1)
		go func(key string) {
			defer group.Done()
			code, _ := h.call("staff", "POST", "appointments", input, key)
			results <- code
		}(key)
	}
	group.Wait()
	close(results)
	wins, conflicts := 0, 0
	for code := range results {
		if code == 200 {
			wins++
		} else if code == 409 {
			conflicts++
		} else {
			t.Fatalf("unexpected concurrency response %d", code)
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatal(wins, conflicts)
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count)
	if count != 1 {
		t.Fatal("concurrent request left duplicate appointments", count)
	}
}

func TestReceptionFollowupUsesLatestBranchAndCanonicalPatientWithoutRewritingSource(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "root", "p", "", "saved", "2026-10-07")
	seedReceptionFollowup(t, h, "left", "p", "root", "saved", "2026-10-08")
	seedReceptionFollowup(t, h, "right", "p", "root", "saved", "2026-10-09")
	h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`)
	code, out := h.call("staff", "GET", "reception/followups?status=pending", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	rows := out["data"].([]any)
	if len(rows) != 1 {
		t.Fatal("one revision family appeared as multiple requests", out)
	}
	row := rows[0].(map[string]any)
	if row["id"] != "right" || row["patientId"] != "q" || row["sourcePatientId"] != "p" {
		t.Fatal(row)
	}
	h.post("appointments", `{"patientId":"q","day":"2026-10-09","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"right","followupRecordVersion":1}`, "canonical-followup", 200)
	var patient string
	h.db.QueryRow(`SELECT patient_id FROM records WHERE id='right'`).Scan(&patient)
	if patient != "p" {
		t.Fatal("source was reanchored", patient)
	}
}

func TestReceptionFollowupVisitRestoreCannotDuplicateRebookedRequest(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-06")
	input := `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"f","followupRecordVersion":1}`
	first := h.post("appointments", input, "first-followup", 200)["data"].(map[string]any)["id"].(string)
	visit := arrival(t, h, "p", first, "attend-followup")
	id := visit["id"].(string)
	h.post("visits/"+id+"/cancel", `{"version":1,"reason":"Family left before consultation"}`, "cancel-attended-followup", 200)
	// The cancelled booking closes its request; the doctor's new date reopens it.
	h.post("appointments", input, "rebook-cancelled-followup", 409)
	seedReceptionFollowup(t, h, "revision", "p", "f", "saved", "2026-10-07")
	h.post("appointments", `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"revision","followupRecordVersion":1}`, "replacement-followup", 200)
	h.post("visits/"+id+"/restore", `{"version":2}`, "restore-old-followup-visit", 409)
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointment_followup_requests l JOIN appointments a ON a.id=l.appointment_id WHERE l.root_record_id='f' AND a.status<>'cancelled'`).Scan(&count)
	if count != 1 {
		t.Fatal("visit restore duplicated active follow-up bookings", count)
	}
}

func TestReceptionFollowupListShowsTheBookedVisitTypeAfterAnEdit(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_insert(value,'$.visitTypes[#]',json('{"id":"followup","nameAr":"متابعة","nameEn":"Follow-up","durationMinutes":15,"priceMinor":5000,"enabled":true}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
	booked := h.post("appointments", core.JSON(map[string]any{"patientId": "p", "day": "2026-10-07", "visitType": "consult", "priority": "normal", "source": "doctor-followup", "followupRecordId": "f", "followupRecordVersion": 1}), "book", 200)["data"].(map[string]any)
	edit := core.JSON(map[string]any{"version": 1, "day": "2026-10-07", "visitType": "followup", "priority": "normal", "source": "doctor-followup", "notes": "", "reason": "type"})
	if code, out := h.call("staff", "PUT", "appointments/"+booked["id"].(string), edit, "edit-type"); code != 200 {
		t.Fatal(code, out)
	}
	for _, query := range []string{"status=booked", "status=booked&source=all&includeGuardian=true"} {
		code, out := h.call("staff", "GET", "reception/followups?"+query, "", "")
		if code != 200 || len(out["data"].([]any)) != 1 {
			t.Fatal(query, code, out)
		}
		row := out["data"].([]any)[0].(map[string]any)
		if row["visitType"] != "consult" || row["appointmentVisitType"] != "followup" || row["appointmentVisitTypeNameAr"] != "متابعة" || row["appointmentVisitTypeNameEn"] != "Follow-up" {
			t.Fatal("booked follow-ups must report the booking's own visit type next to the doctor's request", query, row)
		}
	}
}

func TestReceptionFollowupsIncludeDoctorNotes(t *testing.T) {
	h := setup(t)
	body := core.JSON(map[string]any{"type": "consult", "targetDate": "2026-10-08", "notes": "  Book the first slot after labs  ", "diagnosis": "private clinical text"})
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('noted','p','followup',?,'saved','s','2026-10-06T09:00:00Z')`, body); err != nil {
		t.Fatal(err)
	}
	seedReceptionFollowup(t, h, "plain", "q", "", "saved", "2026-10-09")
	code, out := h.call("staff", "GET", "reception/followups?source=doctor_followup&status=pending", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	notes := map[string]any{}
	for _, entry := range out["data"].([]any) {
		row := entry.(map[string]any)
		notes[row["id"].(string)] = row["notes"]
	}
	if notes["noted"] != "Book the first slot after labs" || notes["plain"] != "" {
		t.Fatal(notes)
	}
}
