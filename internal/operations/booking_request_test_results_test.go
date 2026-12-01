package operations

import (
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianUsesCatalogCategoriesAndSeesReportsOnConfirmedBooking(t *testing.T) {
	h := bookingRequestHarness(t)
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"investigationCategories":["اختبارات الحساسية"],"investigations":[{"category":"وظائف القلب"}]}','now')`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("guardian", "GET", "booking-rules", "", "")
	want := []any{"laboratory", "imaging", "اختبارات الحساسية", "وظائف القلب", "other"}
	if code != 200 || !reflect.DeepEqual(out["data"].(map[string]any)["investigationCategories"], want) {
		t.Fatalf("guardian categories: %d %v", code, out)
	}
	code, out = h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Guardian complaint","notes":"Guardian notes","testResults":[{"name":"Test","category":"اختبارات الحساسية","result":"Reported"}]}`, "catalog-category")
	if code != 200 {
		t.Fatalf("request: %d %v", code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	h.post("booking-requests/"+id+"/approve", `{"version":1,"day":"2026-10-06","chiefComplaint":"Reception complaint","notes":"Reception notes"}`, "approve-category", 200)
	const confirmedPath = "appointments?day=2026-10-06&bookingsOnly=true&includeTestResults=true"
	code, out = h.call("guardian", "GET", confirmedPath, "", "")
	if code != 200 {
		t.Fatalf("confirmed booking: %d %v", code, out)
	}
	appointments := out["data"].([]any)
	if len(appointments) != 1 {
		t.Fatalf("confirmed bookings: %v", appointments)
	}
	booking := appointments[0].(map[string]any)
	if booking["chiefComplaint"] != "Guardian complaint" || booking["guardianRequestNotes"] != "Guardian notes" {
		t.Fatalf("original request details: %v", booking)
	}
	reports, _ := appointments[0].(map[string]any)["testResults"].([]any)
	if len(reports) != 1 || reports[0].(map[string]any)["category"] != want[2] {
		t.Fatalf("confirmed report: %v", appointments)
	}
	if _, err := h.db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('other','guardian','other','Other','hash','now');
INSERT INTO bindings(id,patient_id,guardian_id,relationship,verified_by,verified_at,evidence_note) VALUES('other-binding','p','other','parent','s','now','verified');`); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest("GET", "/api/v1/guardian/"+confirmedPath, nil)
	response := httptest.NewRecorder()
	h.mux.ServeHTTP(response, request.WithContext(core.WithActor(request.Context(), core.Actor{ID: "other", Portal: "guardian"})))
	var other struct{ Data []map[string]any }
	if err := json.Unmarshal(response.Body.Bytes(), &other); err != nil || response.Code != 200 || len(other.Data) != 1 || other.Data[0]["testResults"] != nil || other.Data[0]["chiefComplaint"] != nil || other.Data[0]["guardianRequestNotes"] != nil {
		t.Fatalf("other guardian appointment projection: %d %v %v", response.Code, other.Data, err)
	}
}

// A guardian may report external test results with a booking request, in the
// shape reception records them. They are kept in order with the request and
// shown to the clinic when reviewing.
func TestBookingRequestKeepsGuardianTestResults(t *testing.T) {
	h := bookingRequestHarness(t)
	if _, err := h.db.Exec(`INSERT INTO booking_request_files(id,patient_id,guardian_id,name,media_type,size,blob_key,created_at) VALUES('report','p','g','cbc.pdf','application/pdf',10,'blob','2026-10-06T05:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	body := `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Cough","testResults":[` +
		`{"name":"  CBC ","category":"laboratory","testDate":"2026-10-01","source":"Hospital","provider":"City Lab","result":"Hb 11.2 g/dL","attachmentIds":["report"]},` +
		`{"name":"Chest X-ray","category":"imaging","result":"Clear"}]}`
	status, out := h.call("guardian", "POST", "booking-requests", body, "request-results")
	if status != 200 {
		t.Fatalf("create request: %d %v", status, out)
	}
	request := out["data"].(map[string]any)
	results, _ := request["testResults"].([]any)
	if len(results) != 2 {
		t.Fatalf("results not returned: %v", request)
	}
	first := results[0].(map[string]any)
	if first["name"] != "CBC" || first["category"] != "laboratory" || first["testDate"] != "2026-10-01" || first["source"] != "Hospital" || first["provider"] != "City Lab" || first["result"] != "Hb 11.2 g/dL" {
		t.Fatalf("first result: %v", first)
	}
	files := first["attachments"].([]any)
	if len(files) != 1 || files[0].(map[string]any)["id"] != "report" || files[0].(map[string]any)["name"] != "cbc.pdf" {
		t.Fatalf("attachment not linked: %v", first)
	}
	if second := results[1].(map[string]any); second["category"] != "imaging" || len(second["attachments"].([]any)) != 0 {
		t.Fatalf("second result: %v", second)
	}

	status, out = h.call("staff", "GET", "booking-requests/"+request["id"].(string), "", "")
	if status != 200 || len(out["data"].(map[string]any)["testResults"].([]any)) != 2 {
		t.Fatalf("staff detail: %d %v", status, out)
	}
	status, out = h.call("staff", "GET", "booking-requests?status=pending", "", "")
	if status != 200 || len(out["data"].([]any)) != 1 || len(out["data"].([]any)[0].(map[string]any)["testResults"].([]any)) != 2 {
		t.Fatalf("staff list: %d %v", status, out)
	}
	status, out = h.call("staff", "GET", "reception/followups?includeGuardian=true", "", "")
	if status != 200 {
		t.Fatalf("reception requests: %d %v", status, out)
	}
	found := false
	for _, row := range out["data"].([]any) {
		entry := row.(map[string]any)
		if entry["source"] != "guardian_portal" {
			continue
		}
		found = true
		embedded := entry["guardianRequest"].(map[string]any)["testResults"].([]any)
		if len(embedded) != 2 || embedded[0].(map[string]any)["provider"] != "City Lab" || len(embedded[0].(map[string]any)["attachments"].([]any)) != 1 {
			t.Fatalf("reception embedded results: %v", embedded)
		}
	}
	if !found {
		t.Fatalf("guardian request missing from reception list: %v", out)
	}

	// A file already sent with one request cannot be sent again.
	again := `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","chiefComplaint":"Cough","testResults":[{"name":"CBC","category":"laboratory","attachmentIds":["report"]}]}`
	if status, out = h.call("guardian", "POST", "booking-requests", again, "reuse-file"); status != 409 || out["error"].(map[string]any)["code"] != "booking_request_file_unavailable" {
		t.Fatalf("reused file accepted: %d %v", status, out)
	}
}

func TestGuardianUpdatesBookingRequestReports(t *testing.T) {
	h := bookingRequestHarness(t)
	if _, err := h.db.Exec(`INSERT INTO booking_request_files(id,patient_id,guardian_id,name,media_type,size,blob_key,created_at) VALUES
		('keep','p','g','keep.pdf','application/pdf',10,'blob','2026-10-06T05:00:00Z'),
		('remove','p','g','remove.pdf','application/pdf',10,'blob','2026-10-06T05:00:00Z'),
		('other-patient','q','g','other.pdf','application/pdf',10,'blob','2026-10-06T05:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","testResults":[{"name":"CBC","category":"laboratory","attachmentIds":["keep","remove"]}]}`, "create-reports")
	if code != 200 {
		t.Fatalf("create request: %d %v", code, out)
	}
	path := "booking-requests/" + out["data"].(map[string]any)["id"].(string)
	edit := func(key, attachments string) (int, map[string]any) {
		return h.call("guardian", "PATCH", path, `{"version":1,"day":"2026-10-07","visitType":"consult","priority":"normal","testResults":[{"name":"Updated CBC","category":"laboratory","attachmentIds":`+attachments+`}]}`, key)
	}
	if code, out = edit("other-file", `["keep","other-patient"]`); code != 409 || out["error"].(map[string]any)["code"] != "booking_request_file_unavailable" {
		t.Fatalf("unauthorized file: %d %v", code, out)
	}
	if code, out = edit("keep-file", `["keep"]`); code != 200 {
		t.Fatalf("edit request: %d %v", code, out)
	}
	updated := out["data"].(map[string]any)
	result := updated["testResults"].([]any)[0].(map[string]any)
	files := result["attachments"].([]any)
	if updated["startAt"].(string)[:10] != "2026-10-07" || result["name"] != "Updated CBC" || len(files) != 1 || files[0].(map[string]any)["id"] != "keep" {
		t.Fatalf("edited request: %v", updated)
	}
	var removed int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM booking_request_files WHERE id='remove'`).Scan(&removed); err != nil || removed != 0 {
		t.Fatalf("removed report: count=%d err=%v", removed, err)
	}
}

func TestBookingRequestRejectsInvalidTestResults(t *testing.T) {
	h := bookingRequestHarness(t)
	if _, err := h.db.Exec(`INSERT INTO booking_request_files(id,patient_id,guardian_id,name,media_type,size,blob_key,created_at) VALUES('other-patient','q','g','x.pdf','application/pdf',10,'blob','2026-10-06T05:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	for name, test := range map[string]struct {
		results string
		status  int
	}{
		"missing name":       {`[{"name":" ","category":"laboratory","result":"x"}]`, 400},
		"missing category":   {`[{"name":"CBC","result":"x"}]`, 400},
		"unknown category":   {`[{"name":"CBC","category":"genetics","result":"x"}]`, 400},
		"no result or file":  {`[{"name":"CBC","category":"laboratory","result":""}]`, 400},
		"bad date":           {`[{"name":"CBC","category":"laboratory","result":"x","testDate":"2026-02-30"}]`, 400},
		"future date":        {`[{"name":"CBC","category":"laboratory","result":"x","testDate":"2026-10-07"}]`, 400},
		"other patient file": {`[{"name":"CBC","category":"laboratory","attachmentIds":["other-patient"]}]`, 409},
		"unknown file":       {`[{"name":"CBC","category":"laboratory","attachmentIds":["missing"]}]`, 409},
	} {
		body := `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Cough","testResults":` + test.results + `}`
		status, out := h.call("guardian", "POST", "booking-requests", body, "invalid-"+name)
		if status != test.status {
			t.Fatalf("%s: %d %v", name, status, out)
		}
	}
	var count int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM booking_requests").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("invalid results still created %d requests", count)
	}
}

// Once reception records the arrival from a guardian request, the results the
// guardian reported with it are readable on the visit.
func TestVisitShowsGuardianReportedResultsAfterArrival(t *testing.T) {
	h := bookingRequestHarness(t)
	if _, err := h.db.Exec(`INSERT INTO booking_request_files(id,patient_id,guardian_id,name,media_type,size,blob_key,created_at) VALUES('report','p','g','cbc.pdf','application/pdf',10,'blob','2026-10-06T05:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Cough","testResults":[{"name":"CBC","category":"laboratory","result":"Hb 11.2","attachmentIds":["report"]}]}`, "visit-results")
	if code != 200 {
		t.Fatalf("request: %d %v", code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	approved := h.post("booking-requests/"+id+"/approve", `{"version":1,"day":"2026-10-06"}`, "approve-visit-results", 200)["data"].(map[string]any)
	visit := h.post("visits", core.JSON(map[string]any{"patientId": "p", "appointmentId": approved["appointment"].(map[string]any)["id"]}), "arrive-visit-results", 200)["data"].(map[string]any)
	code, out = h.call("staff", "GET", "visits/"+visit["id"].(string)+"/booking-test-results", "", "")
	if code != 200 {
		t.Fatalf("visit results: %d %v", code, out)
	}
	data := out["data"].(map[string]any)
	results := data["testResults"].([]any)
	if data["requestId"] != id || len(results) != 1 || results[0].(map[string]any)["name"] != "CBC" || len(results[0].(map[string]any)["attachments"].([]any)) != 1 {
		t.Fatalf("visit results: %v", data)
	}
	code, out = h.call("staff", "GET", "patients/p/booking-test-result-visits", "", "")
	if visits, _ := out["data"].([]any); code != 200 || len(visits) != 1 || visits[0].(map[string]any)["visitId"] != visit["id"] {
		t.Fatalf("result visits: %d %v", code, out)
	}
	if code, out = h.call("staff", "GET", "patients/other/booking-test-result-visits", "", ""); code != 404 {
		t.Fatalf("other patient: %d %v", code, out)
	}
	// The guardian reads the results they sent, on the visit and in its list.
	code, out = h.call("guardian", "GET", "visits/"+visit["id"].(string)+"/booking-test-results", "", "")
	if code != 200 || len(out["data"].(map[string]any)["testResults"].([]any)) != 1 {
		t.Fatalf("guardian visit results: %d %v", code, out)
	}
	code, out = h.call("guardian", "GET", "patients/p/booking-test-result-visits", "", "")
	if visits, _ := out["data"].([]any); code != 200 || len(visits) != 1 {
		t.Fatalf("guardian result visits: %d %v", code, out)
	}
	if code, out = h.call("guardian", "GET", "patients/other/booking-test-result-visits", "", ""); code != 404 {
		t.Fatalf("guardian unbound patient: %d %v", code, out)
	}
	if code, out = h.call("staff", "GET", "visits/missing/booking-test-results", "", ""); code != 404 {
		t.Fatalf("missing visit: %d %v", code, out)
	}
}
