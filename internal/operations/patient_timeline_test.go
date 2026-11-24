package operations

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func seedPatientTimeline(t *testing.T, h *harness) {
	t.Helper()
	for _, query := range []string{
		`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('timeline-alias','Original child','p','now')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES
 ('linked','timeline-alias','','','consult','normal','phone',10000,'arrived','s','2020-01-01T08:00:00Z'),
 ('future','p','2020-01-01T08:00:00Z','','consult','normal','staff',10000,'scheduled','s','2020-01-01T08:00:00Z'),
 ('middle','timeline-alias','','','consult','normal','staff',10000,'cancelled','s','2030-01-30T08:00:00Z'),
 ('legacy','p','2030-01-09T08:00:00Z','2030-01-09T08:20:00Z','consult','normal','staff',10000,'no_show','s','2030-01-30T08:00:00Z'),
 ('outside','q','2030-01-31T08:00:00Z','','consult','normal','staff',10000,'scheduled','s','now')`,
		`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES('linked','2030-01-21',1),('future','2030-01-20',1),('middle','2030-01-13',2)`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,chief_complaint,created_at) VALUES
 ('v-latest','timeline-alias','linked','consult','normal','2030-01-14T10:00:00Z','2030-01-14T10:00:00Z',1,'{}','{"weight":{"value":12,"unit":"kg"}}','Private complaint','2020-01-01T08:00:00Z'),
 ('v-middle','p',NULL,'consult','normal','2030-01-12T08:00:00Z','2030-01-12T08:00:00Z',2,'{}','{}','','2030-01-30T08:00:00Z'),
 ('v-same','p',NULL,'consult','normal','2030-01-12T08:00:00Z','2030-01-12T08:00:00Z',3,'{}','{}','','2030-01-30T08:00:00Z'),
 ('v-old','p',NULL,'consult','normal','2030-01-10T08:00:00Z','2030-01-10T08:00:00Z',4,'{}','{}','','2030-01-30T08:00:00Z')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('timeline-session','v-latest','2030-01-14T10:05:00Z','s','2030-01-14T10:20:00Z','s')`,
		`INSERT INTO appointment_intake(appointment_id,chief_complaint) VALUES('future','Private booked complaint')`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
}

func timelineRequest(t *testing.T, h *harness, query string, permissions ...string) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	r := httptest.NewRequest("GET", "/api/v1/staff/patient-visit-history?"+query, nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil && w.Code != 404 {
		t.Fatal(err)
	}
	return w, out
}

func TestPatientTimelinePaginatesCombinedHistoryAfterSortingAndDeduplication(t *testing.T) {
	h := setup(t)
	seedPatientTimeline(t, h)
	var ids []string
	for offset := 0; offset < 8; offset += 2 {
		w, out := timelineRequest(t, h, fmt.Sprintf("patientId=timeline-alias&kind=all&limit=2&offset=%d", offset), "*")
		if w.Code != 200 {
			t.Fatal(w.Code, out)
		}
		data := out["data"].(map[string]any)
		counts := data["counts"].(map[string]any)
		if counts["all"] != float64(7) || counts["visit"] != float64(4) || counts["appointment"] != float64(3) {
			t.Fatal(counts)
		}
		if w.Header().Get("X-Page-Limit") != "2" || w.Header().Get("X-Page-Offset") != fmt.Sprint(offset) || (w.Header().Get("X-Has-More") == "true") != (offset < 6) {
			t.Fatal(w.Header())
		}
		for _, raw := range data["items"].([]any) {
			row := raw.(map[string]any)
			ids = append(ids, row["id"].(string))
			if row["id"] == "v-latest" {
				if row["patientId"] != "timeline-alias" || row["bookingOrder"] != float64(1) || len(row["roomSessions"].([]any)) != 1 || row["observations"] == nil {
					t.Fatal("visit detail or original identity lost", row)
				}
			}
		}
	}
	if !reflect.DeepEqual(ids, []string{"future", "v-latest", "middle", "v-middle", "v-same", "v-old", "legacy"}) {
		t.Fatal(ids)
	}
	w, out := timelineRequest(t, h, "patientId=p&kind=appointment&limit=2&offset=2", "*")
	if w.Code != 200 || len(out["data"].(map[string]any)["items"].([]any)) != 1 || out["data"].(map[string]any)["items"].([]any)[0].(map[string]any)["id"] != "legacy" {
		t.Fatal(w.Code, out)
	}
}

func TestPatientDirectoryTimelineIncludesBookingsWithRegistryReadOnly(t *testing.T) {
	h := setup(t)
	seedPatientTimeline(t, h)
	w, out := timelineRequest(t, h, "context=directory&patientId=p&limit=100", "patients.read")
	if w.Code != 200 {
		t.Fatal(w.Code, out)
	}
	data := out["data"].(map[string]any)
	if data["counts"].(map[string]any)["all"] != float64(7) || len(data["items"].([]any)) != 7 {
		t.Fatal(data)
	}
	for _, raw := range data["items"].([]any) {
		row := raw.(map[string]any)
		if row["observations"] != nil || row["chiefComplaint"] != nil || row["priceMinor"] != nil {
			t.Fatal("private data disclosed", row)
		}
	}
	if w, out := timelineRequest(t, h, "context=directory&patientId=p", "appointments.read"); w.Code != 403 {
		t.Fatal(w.Code, out)
	}
}

func TestPatientTimelinePreservesReadScopesAndFilters(t *testing.T) {
	h := setup(t)
	seedPatientTimeline(t, h)
	for _, item := range []struct {
		permissions      []string
		visits, bookings float64
	}{
		{[]string{"clinical.read"}, 4, 0},
		{[]string{"visits.read"}, 4, 0},
		{[]string{"appointments.read"}, 0, 4},
		{[]string{"clinical.read", "appointments.read"}, 4, 3},
	} {
		w, out := timelineRequest(t, h, "patientId=p&kind=all&limit=10", item.permissions...)
		if w.Code != 200 {
			t.Fatal(w.Code, out)
		}
		data := out["data"].(map[string]any)
		counts := data["counts"].(map[string]any)
		if counts["visit"] != item.visits || counts["appointment"] != item.bookings {
			t.Fatal(item, counts)
		}
		clinical := reflect.DeepEqual(item.permissions, []string{"clinical.read"}) || len(item.permissions) == 2
		for _, raw := range data["items"].([]any) {
			row := raw.(map[string]any)
			if !clinical && (row["observations"] != nil || row["chiefComplaint"] != nil) {
				t.Fatal("clinical data disclosed", row)
			}
			if row["kind"] == "appointment" && row["priceMinor"] != nil {
				t.Fatal("financial scope broadened", row)
			}
		}
	}
	for _, query := range []string{"patientId=p&kind=visit", "patientId=p&kind=appointment"} {
		permissions := []string{"appointments.read"}
		if query == "patientId=p&kind=appointment" {
			permissions = []string{"clinical.read"}
		}
		if w, out := timelineRequest(t, h, query, permissions...); w.Code != 403 {
			t.Fatal(w.Code, out)
		}
	}
	if w, out := timelineRequest(t, h, "patientId=p", "patients.read"); w.Code != 403 {
		t.Fatal(w.Code, out)
	}
	for _, query := range []string{"kind=all", "patientId=p&kind=wrong", "patientId=p&limit=0", "patientId=p&offset=-1"} {
		if w, out := timelineRequest(t, h, query, "*"); w.Code != 400 {
			t.Fatal(query, w.Code, out)
		}
	}
}

func TestPatientTimelineClinicalContextIncludesBookingsWithoutGenericScopeExpansion(t *testing.T) {
	h := setup(t)
	seedPatientTimeline(t, h)
	w, out := timelineRequest(t, h, "patientId=p&kind=all&context=clinical&limit=10", "clinical.read")
	if w.Code != 200 {
		t.Fatal(w.Code, out)
	}
	data := out["data"].(map[string]any)
	counts := data["counts"].(map[string]any)
	if counts["visit"] != float64(4) || counts["appointment"] != float64(3) || len(data["items"].([]any)) != 7 {
		t.Fatal(data)
	}
	for _, raw := range data["items"].([]any) {
		if raw.(map[string]any)["priceMinor"] != nil {
			t.Fatal("clinical context included price", raw)
		}
	}
	if w, out = timelineRequest(t, h, "patientId=p&kind=all&context=clinical", "appointments.read"); w.Code != 403 {
		t.Fatal("nonclinical context admitted", w.Code, out)
	}
	if w, out = timelineRequest(t, h, "patientId=p&context=unknown", "clinical.read"); w.Code != 400 {
		t.Fatal("unknown context admitted", w.Code, out)
	}
}

func TestPatientTimelineClinicalAppointmentSelectionFindsBookingOrArrival(t *testing.T) {
	h := setup(t)
	seedPatientTimeline(t, h)
	for _, tc := range []struct{ appointment, id, kind string }{
		{"future", "future", "appointment"},
		{"linked", "v-latest", "visit"},
		{"outside", "", ""},
		{"missing", "", ""},
	} {
		w, out := timelineRequest(t, h, "patientId=p&kind=all&context=clinical&appointmentId="+tc.appointment+"&limit=1", "clinical.read")
		if w.Code != 200 {
			t.Fatal(w.Code, out)
		}
		items := out["data"].(map[string]any)["items"].([]any)
		if tc.id == "" {
			if len(items) != 0 {
				t.Fatal("foreign or missing appointment returned", tc, items)
			}
			continue
		}
		if len(items) != 1 || items[0].(map[string]any)["id"] != tc.id || items[0].(map[string]any)["kind"] != tc.kind || w.Header().Get("X-Has-More") != "false" {
			t.Fatal(tc, items, w.Header())
		}
	}
	if w, out := timelineRequest(t, h, "patientId=p&appointmentId=future", "appointments.read"); w.Code != 400 {
		t.Fatal("exact booking selector accepted outside clinical context", w.Code, out)
	}
}

func TestPatientTimelineNamesDisabledVisitTypes(t *testing.T) {
	h := setup(t)
	seedPatientTimeline(t, h)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].enabled',json('false')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	w, out := timelineRequest(t, h, "context=directory&patientId=p&limit=100", "patients.read")
	if w.Code != 200 {
		t.Fatal(w.Code, out)
	}
	for _, raw := range out["data"].(map[string]any)["items"].([]any) {
		row := raw.(map[string]any)
		if row["visitType"] != "consult" || row["visitTypeNameAr"] != "كشف" || row["visitTypeNameEn"] != "Consult" {
			t.Fatal("disabled visit type lost its configured names", row)
		}
	}
}
