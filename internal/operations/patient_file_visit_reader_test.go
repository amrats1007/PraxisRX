package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPatientFileClinicalReaderHasVisitHistoryWithoutRegistryGrant(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,chief_complaint,created_at) VALUES('history','p','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'{}','Historical complaint','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	m := http.NewServeMux()
	New(h.e).Register(m, func(permission string, fn http.HandlerFunc) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a := core.ActorFrom(r.Context())
			if !core.CanAny(a, permission) {
				core.Fail(w, r, core.E("forbidden", 403))
				return
			}
			fn(w, r)
		})
	})
	r := httptest.NewRequest("GET", "/api/v1/staff/visits?patientId=p&limit=25", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.read"}}))
	w := httptest.NewRecorder()
	m.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	r = httptest.NewRequest("GET", "/api/v1/staff/patients?search=p", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.read"}}))
	w = httptest.NewRecorder()
	m.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("registry scope broadened", w.Code, w.Body.String())
	}
}

func TestPatientFileVisitPreservesLinkedBookingSchedule(t *testing.T) {
	h := setup(t)
	for _, query := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES('booked','p','2030-01-14T08:00:00Z','2030-01-14T08:20:00Z','consult','normal','staff',1000,'arrived','s','2030-01-13T08:00:00Z')`,
		`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) VALUES('booked','2030-01-14',7,0)`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('booked-visit','p','booked','consult','normal','2030-01-14T08:00:00Z','2030-01-14T08:10:00Z',1,'{}','2030-01-14T08:10:00Z')`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "GET", "visits?patientId=p", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	visit := out["data"].([]any)[0].(map[string]any)
	if visit["bookingDay"] != "2030-01-14" || visit["visitDate"] != "2030-01-14" || visit["bookingOrder"] != float64(7) || visit["bookingStatus"] != "arrived" || visit["bookingStartAt"] != "2030-01-14T08:00:00Z" {
		t.Fatal("registered visit lost booking schedule", visit)
	}
}
