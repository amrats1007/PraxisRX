package operations

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestVisitHistoryIncludesOrderedRoomSessionsWithinPatientAndPage(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,chief_complaint,created_at) VALUES
('recent','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','{"weight":{"value":12.5,"unit":"kg"}}','Recorded complaint','2026-10-06T09:00:00Z'),
('older','p','consult','normal','2026-10-05T09:00:00Z','2026-10-05T09:00:00Z',2,'[]','{}','','2026-10-05T09:00:00Z'),
('other','q','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',3,'[]','{}','','2026-10-06T09:00:00Z')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES
('registered-booking','p','2026-10-06T09:00:00Z','2026-10-06T09:20:00Z','consult','normal','staff','Original booking notes',10000,'s','2026-10-05T09:00:00Z'),
('legacy-booking','p','2026-10-05T09:00:00Z','2026-10-05T09:20:00Z','consult','normal','staff','Booking notes preserved',10000,'s','2026-10-04T09:00:00Z')`,
		`UPDATE visits SET appointment_id='registered-booking',priority='urgent' WHERE id='recent'`,
		`UPDATE visits SET appointment_id='legacy-booking' WHERE id='older'`,
		`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('recent','2026-10-06','phone','Visit registration notes')`,
		`INSERT INTO visit_registration_origins(visit_id,origin) VALUES('recent','direct'),('older','booking')`,
		`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('registered-booking','transfer','wallet'),('legacy-booking','cash','')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES
('z-first','recent','2026-10-06T10:00:00Z','s','2026-10-06T10:15:00Z','s'),
('a-return','recent','2026-10-06T14:00:00+03:00','s',NULL,NULL),
('unrelated','other','2026-10-06T07:00:00Z','s','2026-10-06T07:15:00Z','s')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "GET", "visits?patientId=p&limit=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	visits := out["data"].([]any)
	if len(visits) != 1 || visits[0].(map[string]any)["id"] != "recent" {
		t.Fatal("visit pagination changed", visits)
	}
	visit := visits[0].(map[string]any)
	sessions, ok := visit["roomSessions"].([]any)
	if !ok || len(sessions) != 2 {
		t.Fatal("missing complete room session history", visit)
	}
	first, second := sessions[0].(map[string]any), sessions[1].(map[string]any)
	if first["enteredAt"] != "2026-10-06T10:00:00Z" || first["exitedAt"] != "2026-10-06T10:15:00Z" || second["enteredAt"] != "2026-10-06T14:00:00+03:00" || second["exitedAt"] != nil {
		t.Fatal("room entries and exits lost their chronological pairing", sessions)
	}
	if len(first) != 2 || len(second) != 2 {
		t.Fatal("room history exposed unrelated actor metadata", sessions)
	}
	if visit["observations"].(map[string]any)["weight"].(map[string]any)["value"] != 12.5 {
		t.Fatal("stored measurements changed", visit)
	}
	if visit["notes"] != "Visit registration notes" || visit["priority"] != "urgent" {
		t.Fatal("visit notes or priority missing from history", visit)
	}
	if visit["source"] != "phone" || visit["registrationOrigin"] != "direct" || visit["paymentMode"] != "transfer" || visit["transferType"] != "wallet" {
		t.Fatal("recorded registration source, origin or payment method lost", visit)
	}
	code, out = h.call("staff", "GET", "visits?patientId=p&limit=1&offset=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	older := out["data"].([]any)[0].(map[string]any)
	if older["id"] != "older" || len(older["roomSessions"].([]any)) != 0 {
		t.Fatal("room history leaked between visits or pages", older)
	}
	if older["notes"] != "Booking notes preserved" {
		t.Fatal("legacy visit lost its booking notes", older)
	}
	if older["source"] != "staff" || older["registrationOrigin"] != "booking" || older["paymentMode"] != "cash" {
		t.Fatal("legacy booking metadata lost", older)
	}
	if older["bookingCreatedAt"] != "2026-10-04T09:00:00Z" || visit["bookingCreatedAt"] != nil {
		t.Fatal("booking creation time must come from the explicitly booked appointment, not its schedule or an internal direct appointment", older["bookingCreatedAt"], visit["bookingCreatedAt"])
	}

	request := httptest.NewRequest("GET", "/api/v1/staff/visits?patientId=p&limit=1", nil)
	request = request.WithContext(core.WithActor(request.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"patients.read"}}))
	response := httptest.NewRecorder()
	h.mux.ServeHTTP(response, request)
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &out) != nil {
		t.Fatal(response.Code, response.Body.String())
	}
	operational := out["data"].([]any)[0].(map[string]any)
	if _, exists := operational["observations"]; exists {
		t.Fatal("registry reader gained clinical measurements", operational)
	}
	if len(operational["roomSessions"].([]any)) != 2 {
		t.Fatal("registry reader lost operational room times", operational)
	}
	if operational["notes"] != "Visit registration notes" {
		t.Fatal("registry reader lost operational visit notes", operational)
	}
}
