package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// A guardian stages report files for a booking request's external results.
// Only that guardian reads a staged file; staff read it once it is sent.
func TestGuardianBookingRequestFiles(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	other := fileActor(t, a, "other-guardian", "guardian", []string{})
	for _, kind := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('other-guardian',?,?)", kind, core.Now())
	}

	upload := messageSend(t, a, guardian, "/api/v1/guardian/booking-requests/files", "report-upload", map[string]string{"patientId": "child"}, true)
	fileStatus(t, upload, 200)
	file := fileData(t, upload)
	id, _ := file["id"].(string)
	if id == "" || file["mediaType"] != "image/png" || file["name"] != "rash.png" {
		t.Fatalf("upload: %v", file)
	}
	replay := messageSend(t, a, guardian, "/api/v1/guardian/booking-requests/files", "report-upload", map[string]string{"patientId": "child"}, true)
	fileStatus(t, replay, 200)
	if fileData(t, replay)["id"] != id {
		t.Fatal("an idempotent retry stored another file")
	}

	// A guardian may only upload for a patient linked to them.
	fileStatus(t, messageSend(t, a, other, "/api/v1/guardian/booking-requests/files", "other-upload", map[string]string{"patientId": "child"}, true), 404)
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/booking-requests/files", "no-file", map[string]string{"patientId": "child"}, false), 400)

	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/booking-requests/files/"+id, "", ""), 200)
	fileStatus(t, fileJSON(t, a, other, "GET", "/api/v1/guardian/booking-requests/files/"+id, "", ""), 404)
	// Staff never read a file the guardian has not sent with a request.
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/booking-requests/files/"+id, "", ""), 404)

	now := core.Now()
	execFixture(t, a, "INSERT INTO booking_requests(id,patient_id,guardian_id,start_at,visit_type,priority,created_at,updated_at) VALUES('request','child','guardian',?,'consult','normal',?,?)", now, now, now)
	execFixture(t, a, "INSERT INTO booking_request_external_results(id,request_id,position,name,category,created_at) VALUES('result','request',1,'CBC','laboratory',?)", now)
	execFixture(t, a, "UPDATE booking_request_files SET request_id='request',result_id='result' WHERE id=?", id)
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/booking-requests/files/"+id, "", ""), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/booking-requests/files/"+id, "", ""), 200)

	// Once the link is removed the guardian no longer reads the file.
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", now)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/booking-requests/files/"+id, "", ""), 404)
}
