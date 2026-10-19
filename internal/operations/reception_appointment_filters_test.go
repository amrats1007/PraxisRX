package operations

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http/httptest"
	"testing"
)

func appointmentFilterGET(t *testing.T, h *harness, query string, permissions ...string) (int, []any) {
	t.Helper()
	r := httptest.NewRequest("GET", "/api/v1/staff/appointments"+query, nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	rows, _ := out["data"].([]any)
	return w.Code, rows
}
func seedFilterAppointment(t *testing.T, h *harness, id, patient, at, priority, source, status, created string) {
	t.Helper()
	_, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES(?,?,?,?,'consult',?,?,0,?,'s',?)`, id, patient, at, at, priority, source, status, created)
	if err != nil {
		t.Fatal(err)
	}
}
func appointmentIDs(rows []any) []string {
	out := []string{}
	for _, row := range rows {
		out = append(out, row.(map[string]any)["id"].(string))
	}
	return out
}

func TestReceptionAppointmentPatientBadgesFollowCurrentCanonicalPatient(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET gender='female',phone='+201001112233' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`UPDATE patients SET gender='male',phone='+201009998877' WHERE id='q'`); err != nil {
		t.Fatal(err)
	}
	seedFilterAppointment(t, h, "contact-booking", "p", "2026-10-06T10:00:00Z", "normal", "phone", "scheduled", "2026-10-05T08:00:00Z")
	if _, err := h.db.Exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('contact-booking','transfer','wallet')`); err != nil {
		t.Fatal(err)
	}
	for _, merged := range []bool{false, true} {
		wantRoot, wantGender, wantPhone := "p", "female", "+201001112233"
		if merged {
			if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
				t.Fatal(err)
			}
			wantRoot, wantGender, wantPhone = "q", "male", "+201009998877"
		}
		for _, permission := range []string{"appointments.read", "appointments.manage"} {
			for _, query := range []string{"?day=2026-10-06&status=scheduled", "?day=2026-10-06&status=scheduled&payment=paid"} {
				code, rows := appointmentFilterGET(t, h, query, permission)
				if code != 200 || len(rows) != 1 {
					t.Fatal("booking badges could not be read", permission, query, code, rows)
				}
				row := rows[0].(map[string]any)
				if row["patientId"] != "p" || row["canonicalPatientId"] != wantRoot || row["gender"] != wantGender || row["phone"] != wantPhone || row["paymentMode"] != "transfer" || row["transferType"] != "wallet" {
					t.Fatal("booking badges do not match the saved patient and payment", row)
				}
				if _, exposed := row["nationalId"]; exposed {
					t.Fatal("booking read rights disclosed the national ID", row)
				}
			}
		}
	}
}
func TestReceptionAppointmentFiltersBeforePaginationAndStableSort(t *testing.T) {
	h := setup(t)
	for i := 1; i <= 6; i++ {
		priority := "normal"
		if i == 3 || i == 6 {
			priority = "urgent"
		}
		seedFilterAppointment(t, h, fmt.Sprintf("a%d", i), "p", fmt.Sprintf("2026-10-06T%02d:00:00Z", 8+i), priority, "phone", "scheduled", fmt.Sprintf("2026-10-06T08:00:0%dZ", i))
	}
	code, rows := appointmentFilterGET(t, h, "?day=2026-10-06&priority=urgent&sort=slot&limit=1", "appointments.manage")
	if code != 200 || fmt.Sprint(appointmentIDs(rows)) != "[a3]" {
		t.Fatal(code, rows)
	}
	_, rows = appointmentFilterGET(t, h, "?day=2026-10-06&priority=urgent&sort=slot&limit=1&offset=1", "appointments.manage")
	if fmt.Sprint(appointmentIDs(rows)) != "[a6]" {
		t.Fatal(rows)
	}
	_, rows = appointmentFilterGET(t, h, "?day=2026-10-06&limit=2", "appointments.manage")
	if fmt.Sprint(appointmentIDs(rows)) != "[a6 a5]" {
		t.Fatal("legacy order changed", rows)
	}
	h.db.Exec(`UPDATE appointments SET start_at='2026-10-06T10:00:00Z' WHERE id IN ('a1','a2')`)
	for _, sort := range []string{"slot", "name", "arrival", "queue"} {
		_, rows = appointmentFilterGET(t, h, "?day=2026-10-06&sort="+sort+"&limit=2", "appointments.manage")
		if fmt.Sprint(appointmentIDs(rows)) != "[a1 a2]" {
			t.Fatal(sort, rows)
		}
	}
}
func TestReceptionAppointmentStatusesAndSearch(t *testing.T) {
	h := setup(t)
	for i := 1; i <= 5; i++ {
		status := "scheduled"
		if i == 5 {
			status = "cancelled"
		}
		seedFilterAppointment(t, h, fmt.Sprintf("a%d", i), "p", "2026-10-06T10:00:00Z", "normal", "phone", status, "2026-10-06T08:00:00Z")
	}
	for i, status := range []string{"waiting", "in_room", "post_consultation"} {
		id := fmt.Sprintf("v%d", i)
		at := "2026-10-06T09:00:00Z"
		if i == 0 {
			at = "2026-10-05T09:00:00Z"
		}
		seedReceptionVisit(t, h, id, "p", status, at, i+1)
		h.db.Exec(`UPDATE visits SET appointment_id=? WHERE id=?`, fmt.Sprintf("a%d", i+2), id)
	}
	for _, tc := range []struct{ status, ids string }{{"all", "[a1 a2 a3 a4 a5]"}, {"expected", "[a1]"}, {"waiting", "[a2]"}, {"previous", "[a2]"}, {"in_room", "[a3]"}, {"post_consultation", "[a4]"}} {
		code, rows := appointmentFilterGET(t, h, "?status="+tc.status+"&sort=slot", "appointments.manage")
		if code != 200 || fmt.Sprint(appointmentIDs(rows)) != tc.ids {
			t.Fatal(tc, code, rows)
		}
	}
	tx, _ := h.db.Begin()
	if err := identity.RefreshPatientSearch(t.Context(), tx, "p"); err != nil {
		t.Fatal(err)
	}
	tx.Commit()
	code, rows := appointmentFilterGET(t, h, "?search=Child&source=phone&visitType=consult&sort=name", "appointments.manage")
	if code != 200 || len(rows) != 5 {
		t.Fatal(code, rows)
	}
}
func TestReceptionAppointmentValidationAndGuardianScope(t *testing.T) {
	h := setup(t)
	for _, tc := range []struct {
		query string
		perms []string
		want  int
	}{{"?status=absent", []string{"appointments.manage"}, 400}, {"?sort=unsafe", []string{"appointments.manage"}, 400}, {"?visitType=absent", []string{"appointments.manage"}, 400}, {"?fromTime=25:01&day=2026-10-06", []string{"appointments.manage"}, 400}, {"?fromTime=10:00", []string{"appointments.manage"}, 400}, {"?payment=all", []string{"appointments.manage"}, 200}, {"?preparation=all", []string{"appointments.manage"}, 403}, {"?payment=settled", []string{"*"}, 200}, {"?preparation=complete", []string{"*"}, 200}} {
		code, _ := appointmentFilterGET(t, h, tc.query, tc.perms...)
		if code != tc.want {
			t.Fatal(tc.query, code, tc.want)
		}
	}
	seedFilterAppointment(t, h, "bound", "p", "2026-10-06T10:00:00Z", "normal", "phone", "scheduled", "2026-10-06T08:00:00Z")
	seedFilterAppointment(t, h, "hidden", "q", "2026-10-06T09:00:00Z", "urgent", "staff", "scheduled", "2026-10-06T09:00:00Z")
	code, out := h.call("guardian", "GET", "appointments?day=2026-10-06", "", "")
	if code != 200 || fmt.Sprint(appointmentIDs(out["data"].([]any))) != "[bound]" {
		t.Fatal(code, out)
	}
}
func TestReceptionAppointmentCairoDSTTimeRanges(t *testing.T) {
	for _, tc := range []struct {
		day, from, to string
		slots         []string
		ids           string
	}{{"2026-04-24", "01:00", "01:30", []string{"2026-04-23T21:45:00Z", "2026-04-23T22:15:00Z", "2026-04-23T22:45:00Z"}, "[a1]"}, {"2026-10-29", "23:15", "23:45", []string{"2026-10-29T20:30:00Z", "2026-10-29T21:30:00Z", "2026-10-29T21:50:00Z"}, "[a0 a1]"}} {
		t.Run(tc.day, func(t *testing.T) {
			h := setup(t)
			for i, at := range tc.slots {
				seedFilterAppointment(t, h, fmt.Sprintf("a%d", i), "p", at, "normal", "staff", "scheduled", "2026-01-01T00:00:00Z")
			}
			code, rows := appointmentFilterGET(t, h, "?day="+tc.day+"&fromTime="+tc.from+"&toTime="+tc.to+"&sort=slot", "appointments.manage")
			if code != 200 || fmt.Sprint(appointmentIDs(rows)) != tc.ids {
				t.Fatal(code, rows)
			}
		})
	}
}
