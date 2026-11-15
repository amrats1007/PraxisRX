package app

import "testing"

func TestPatientTimelineUsesAuthenticatedIndependentReadScopes(t *testing.T) {
	a, administrator, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('timeline-child','Timeline child','2030-01-01T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,chief_complaint,created_at) VALUES('timeline-visit','timeline-child','consult','normal','2030-01-10T08:00:00Z','2030-01-10T08:00:00Z',1,'{}','{"weight":{"value":12,"unit":"kg"}}','Protected intake','2030-01-10T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('timeline-booking','timeline-child','2030-01-28T08:00:00Z','2030-01-28T08:20:00Z','consult','normal','staff',10000,'doctor','2030-01-01T08:00:00Z')`)
	clinical := fileActor(t, a, "timeline-clinical", "staff", []string{"clinical.read"})
	booking := fileActor(t, a, "timeline-booking-reader", "staff", []string{"appointments.read"})
	registry := fileActor(t, a, "timeline-registry", "staff", []string{"patients.read"})
	path := "/api/v1/staff/patient-visit-history?patientId=timeline-child&limit=1"
	for _, item := range []struct {
		actor fileClient
		kind  string
	}{{clinical, "visit"}, {booking, "appointment"}} {
		response := fileJSON(t, a, item.actor, "GET", path, "", "")
		fileStatus(t, response, 200)
		data := fileData(t, response)
		items := data["items"].([]any)
		if len(items) != 1 || items[0].(map[string]any)["kind"] != item.kind || data["counts"].(map[string]any)["all"] != float64(1) {
			t.Fatal(data)
		}
		if item.kind == "appointment" && (items[0].(map[string]any)["priceMinor"] != nil || items[0].(map[string]any)["chiefComplaint"] != nil) {
			t.Fatal("booking read broadened", data)
		}
	}
	response := fileJSON(t, a, administrator, "GET", path, "", "")
	fileStatus(t, response, 200)
	if response.Header().Get("X-Has-More") != "true" || fileData(t, response)["counts"].(map[string]any)["all"] != float64(2) {
		t.Fatal(response.Header(), response.Body.String())
	}
	fileStatus(t, fileJSON(t, a, clinical, "GET", path+"&kind=appointment", "", ""), 403)
	fileStatus(t, fileJSON(t, a, booking, "GET", path+"&kind=visit", "", ""), 403)
	fileStatus(t, fileJSON(t, a, registry, "GET", path, "", ""), 403)
	directory := fileJSON(t, a, registry, "GET", path+"&context=directory", "", "")
	fileStatus(t, directory, 200)
	if fileData(t, directory)["counts"].(map[string]any)["all"] != float64(2) {
		t.Fatal(directory.Body.String())
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 401)
	fileStatus(t, fileJSON(t, a, fileClient{}, "GET", path, "", ""), 401)
}
