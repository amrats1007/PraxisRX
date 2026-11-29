package operations

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func saveTestRegistrationPolicy(t *testing.T, h *harness, p config.RegistrationPolicy) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('registrationPolicy',?,'2026-10-06') ON CONFLICT(key) DO UPDATE SET value=excluded.value`, core.JSON(p)); err != nil {
		t.Fatal(err)
	}
}

// Legacy queue and projection fixtures intentionally keep multiple visits open.
func allowOpenVisitBookings(t *testing.T, h *harness) {
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{})
}

func TestRegistrationPolicyActionSwitches(t *testing.T) {
	for _, tt := range []struct {
		name, path, method string
		p                  config.RegistrationPolicy
	}{
		{"cancel-booking", "appointments/missing/cancel", "POST", config.RegistrationPolicy{DisableCancellation: true}},
		{"cancel-visit", "visits/missing/cancel", "POST", config.RegistrationPolicy{DisableCancellation: true}},
		{"reschedule", "appointments/missing", "PUT", config.RegistrationPolicy{DisableRescheduling: true}},
		{"restore-booking", "appointments/missing/restore", "POST", config.RegistrationPolicy{DisableRestoration: true}},
		{"restore-visit", "visits/missing/restore", "POST", config.RegistrationPolicy{DisableRestoration: true}},
		{"no-show", "appointments/missing/no-show", "POST", config.RegistrationPolicy{DisableNoShow: true}},
		{"swap", "appointments/missing/swap", "POST", config.RegistrationPolicy{DisableSwap: true}},
		{"reorder", "appointments/missing/reorder", "POST", config.RegistrationPolicy{DisableReorder: true}},
		{"queue-reorder", "visits/missing/queue/reorder", "POST", config.RegistrationPolicy{DisableReorder: true}},
		{"carry-forward", "visits/missing/carry-forward", "POST", config.RegistrationPolicy{DisableCarryForward: true}},
		{"registration-edit", "visits/missing/registration", "POST", config.RegistrationPolicy{DisableRegistrationEdit: true}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := setup(t)
			path := tt.path
			var id string
			if strings.HasPrefix(path, "visits/") {
				v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "seed", 200)["data"].(map[string]any)
				id = v["id"].(string)
			} else {
				id = dailyBooking(t, h, "2026-10-07", 0, "seed")["id"].(string)
			}
			path = strings.Replace(path, "missing", id, 1)
			saveTestRegistrationPolicy(t, h, tt.p)
			requireBookingLimit(t, h, tt.method, path, `{"version":1}`, "disabled", "registration_action_disabled")
		})
	}
}

func TestRegistrationPolicyBookingRules(t *testing.T) {
	for _, tt := range []struct {
		name      string
		p         config.RegistrationPolicy
		day, code string
	}{
		{"disabled", config.RegistrationPolicy{DisableBooking: true}, "2026-10-07", "booking_disabled"},
		{"same-day", config.RegistrationPolicy{DisableSameDayBooking: true}, "2026-10-06", "booking_date_policy"},
		{"minimum", config.RegistrationPolicy{MinAdvanceDays: 2}, "2026-10-07", "booking_date_policy"},
		{"maximum", config.RegistrationPolicy{MaxAdvanceDays: 2}, "2026-10-09", "booking_date_policy"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := setup(t)
			saveTestRegistrationPolicy(t, h, tt.p)
			requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", tt.day), "blocked", tt.code)
		})
	}
	for _, same := range []bool{false, true} {
		t.Run(map[bool]string{true: "allow-same-day", false: "allow-upcoming"}[same], func(t *testing.T) {
			h := setup(t)
			dailyBooking(t, h, "2026-10-07", 0, "first")
			saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{AllowMultipleSameDayBookings: same, AllowBookingWithUpcoming: !same})
			day := "2026-10-08"
			if same {
				day = "2026-10-07"
			}
			h.post("appointments", patientBookingBody("p", day), "allowed", 200)
		})
	}
}

func TestRegistrationPolicyCancellationAndReplay(t *testing.T) {
	h := setup(t)
	id := dailyBooking(t, h, "2026-10-07", 0, "first")["id"].(string)
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableCancellation: true})
	requireBookingLimit(t, h, "POST", "appointments/"+id+"/cancel", `{"version":1,"reason":"changed"}`, "blocked", "registration_action_disabled")
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{})
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"changed"}`, "allowed", 200)
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableCancellation: true})
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"changed"}`, "allowed", 200)
}

func TestRegistrationPolicyCannotUpgradeWaitingVisitToUrgent(t *testing.T) {
	h := setup(t)
	v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "seed", 200)["data"].(map[string]any)
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableUrgent: true})
	requireBookingLimit(t, h, "POST", "visits/"+v["id"].(string)+"/registration", `{"version":1,"visitType":"consult","priority":"urgent","source":"walk-in","reason":"upgrade"}`, "upgrade", "registration_action_disabled")
}

func TestRegistrationPolicyPreventsReorderingThroughBookingEditAndInsertion(t *testing.T) {
	h := setup(t)
	first := dailyBooking(t, h, "2026-10-07", 0, "first")
	h.post("appointments", patientBookingBody("q", "2026-10-07"), "second", 200)
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableReorder: true})
	body := func(rank int) string {
		return fmt.Sprintf(`{"version":1,"day":"2026-10-07","bookingOrder":%d,"visitType":"consult","priority":"normal","source":"phone","reason":"edit"}`, rank)
	}
	requireBookingLimit(t, h, "PUT", "appointments/"+first["id"].(string), body(2), "edit-rank", "registration_action_disabled")
	code, out := h.call("staff", "PUT", "appointments/"+first["id"].(string), body(1), "keep-rank")
	if code != 200 {
		t.Fatal(code, out)
	}
	patient := bookingPatient(t, h, "new-patient")
	insert := strings.TrimSuffix(patientBookingBody(patient, "2026-10-07"), "}") + `,"bookingOrder":1}`
	requireBookingLimit(t, h, "POST", "appointments", insert, "insert-rank", "registration_action_disabled")
	h.post("appointments", patientBookingBody(patient, "2026-10-07"), "append", 200)
}

func TestStoppedBookingsStillAllowEditingSavedBookings(t *testing.T) {
	h := setup(t)
	allowOpenVisitBookings(t, h)
	id := dailyBooking(t, h, "2026-10-07", 0, "booking")["id"].(string)
	saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableBooking: true})
	// A new booking is refused...
	code, out := h.call("staff", "POST", "appointments", patientBookingBody("q", "2026-10-08"), "new")
	if code != 409 || out["error"].(map[string]any)["code"] != "booking_disabled" {
		t.Fatal("new booking must stay stopped", code, out)
	}
	// ...but the saved booking can still be edited and moved.
	if code, out := h.call("staff", "PUT", "appointments/"+id, dailyEditBody("2026-10-09", nil, 1), "edit"); code != 200 {
		t.Fatal("editing a saved booking must stay allowed", code, out)
	}
}

func TestStoppedBookingsStillAllowSwappingAndRestoring(t *testing.T) {
	t.Run("swap", func(t *testing.T) {
		h := setup(t)
		allowOpenVisitBookings(t, h)
		seedSwapAppointments(t, h)
		saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableBooking: true})
		if code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "swap"); code != 200 {
			t.Fatal("swapping saved bookings must stay allowed", code, out)
		}
	})
	t.Run("restore", func(t *testing.T) {
		h := setup(t)
		allowOpenVisitBookings(t, h)
		id := dailyBooking(t, h, "2026-10-07", 0, "booking")["id"].(string)
		h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
		saveTestRegistrationPolicy(t, h, config.RegistrationPolicy{DisableBooking: true})
		if code, out := h.call("staff", "POST", "appointments/"+id+"/restore", `{"version":2}`, "restore"); code != 200 {
			t.Fatal("restoring a cancelled booking must stay allowed", code, out)
		}
	})
}
