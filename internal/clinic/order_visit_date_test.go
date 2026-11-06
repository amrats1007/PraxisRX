package clinic

import (
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestStaffOrderListIncludesOriginalVisitDateWithoutVisitReadPermission(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "order-with-visit")
	if _, err := h.db.Exec(`UPDATE visits SET slot_at='2026-10-02T09:00:00Z',arrived_at='2026-10-03T00:15:00+02:00' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "/api/v1/staff/test-orders?patientId=p", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"results.capture"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	_, out := h.call("staff", "GET", "test-orders?patientId=p", "", "")
	rows := out["data"].([]any)
	if len(rows) != 1 {
		t.Fatal(out)
	}
	order := rows[0].(map[string]any)
	if order["id"] != id || order["visitDate"] != "2026-10-02T09:00:00Z" || order["patientId"] != "p" || order["visitId"] != "v" {
		t.Fatal("order date must come from its original visit", order)
	}
}

func TestStaffOrderVisitDateUsesBookingScheduleBeforeAttendance(t *testing.T) {
	h := setup(t)
	for _, query := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES('booked-date','p','2026-11-01T18:00:00Z','2026-11-01T18:20:00Z','consultation','normal','staff',0,'arrived','s','2026-10-31T09:00:00Z')`,
		`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) VALUES('booked-date','2026-11-01',1,0)`,
		`UPDATE visits SET appointment_id='booked-date',slot_at='2026-11-01T18:00:00Z',arrived_at='2026-11-02T00:15:00+02:00',created_at='2026-11-02T00:15:00+02:00' WHERE id='v'`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "booked-date-order")
	for _, resource := range []string{"test-orders?patientId=p", "test-orders/" + id} {
		code, out := h.call("staff", "GET", resource, "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		var order map[string]any
		if resource == "test-orders/"+id {
			order = out["data"].(map[string]any)
		} else {
			order = out["data"].([]any)[0].(map[string]any)
		}
		if order["visitDate"] != "2026-11-01" {
			t.Fatalf("%s used attendance instead of booking day: %v", resource, order)
		}
		if order["visitTime"] != "2026-11-02T00:15:00+02:00" {
			t.Fatal("actual attendance must remain available for chronology", order)
		}
		if order["patientId"] != "p" || order["visitId"] != "v" {
			t.Fatal("order anchors changed", order)
		}
	}
	for _, tc := range []struct{ query, want string }{
		{`DELETE FROM appointment_booking_positions WHERE appointment_id='booked-date'`, "2026-11-01T18:00:00Z"},
		{`UPDATE appointments SET start_at='' WHERE id='booked-date'`, "2026-11-01T18:00:00Z"},
		{`UPDATE visits SET slot_at='' WHERE id='v'`, "2026-11-02T00:15:00+02:00"},
		{`UPDATE visits SET arrived_at='' WHERE id='v'`, "2026-11-02T00:15:00+02:00"},
	} {
		if _, err := h.db.Exec(tc.query); err != nil {
			t.Fatal(err)
		}
		_, out := h.call("staff", "GET", "test-orders/"+id, "", "")
		if got := out["data"].(map[string]any)["visitDate"]; got != tc.want {
			t.Fatalf("fallback date = %v, want %s", got, tc.want)
		}
	}
}
