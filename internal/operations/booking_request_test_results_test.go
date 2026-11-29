package operations

import (
	"testing"
)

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
