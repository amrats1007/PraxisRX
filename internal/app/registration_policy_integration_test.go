package app

import (
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestBookingPolicyReusesGuardianComplaintWithoutIntakeWrite(t *testing.T) {
	a, _, _, request := bookingHTTPFixture(t)
	settings := config.DefaultRegistrationPolicy()
	settings.RequireBookingComplaint = true
	settings.RequireRegistrationComplaint = true
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('registrationPolicy',?,'2026-11-15') ON CONFLICT(key) DO UPDATE SET value=excluded.value`, core.JSON(settings))
	reviewer := fileActor(t, a, "policy-reviewer", "staff", []string{"appointments.review", "appointments.create", "appointments.manage"})
	fileStatus(t, fileJSON(t, a, reviewer, "POST", "/api/v1/staff/booking-requests/"+request+"/approve", "approve-with-existing-complaint", `{"version":1}`), 200)
	var id, start string
	if err := a.Engine.DB.QueryRow(`SELECT a.id,a.start_at FROM appointments a JOIN booking_requests r ON r.appointment_id=a.id WHERE r.id=?`, request).Scan(&id, &start); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, reviewer, "PUT", "/api/v1/staff/appointments/"+id, "edit-without-intake-permission", core.JSON(map[string]any{"version": 1, "startAt": start, "visitType": "consult", "priority": "normal", "source": "guardian", "notes": "Edited schedule only", "reason": "schedule"})), 200)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM appointment_intake WHERE appointment_id=?`, id).Scan(&count); err != nil || count != 0 {
		t.Fatal("policy validation rewrote intake", count, err)
	}
}
