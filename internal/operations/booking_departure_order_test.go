package operations

import (
	"fmt"
	"testing"
)

func bookingDepartureFixture(t *testing.T) (*harness, []string, string) {
	t.Helper()
	h := setup(t)
	ids := []string{}
	for i := 0; i < 4; i++ {
		patient := "p"
		if i != 1 {
			patient = bookingPatient(t, h, fmt.Sprint("departure-", i))
		}
		ids = append(ids, dailyBookingForPatient(t, h, patient, "2026-10-06", 0, fmt.Sprint("booking-", i))["id"].(string))
	}
	other := dailyBookingForPatient(t, h, "q", "2026-10-07", 0, "other-day")["id"].(string)
	return h, ids, other
}

func bookingDepartureRequest(action, id string) (string, string) {
	if action == "arrive" {
		return "visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, id)
	}
	return "appointments/" + id + "/cancel", `{"version":1,"reason":"Cannot attend"}`
}

func TestBookingDepartureCompactsDayPositions(t *testing.T) {
	for _, action := range []string{"cancel", "arrive"} {
		t.Run(action, func(t *testing.T) {
			h, ids, other := bookingDepartureFixture(t)
			path, body := bookingDepartureRequest(action, ids[1])
			h.post(path, body, "departure", 200)
			checkPosition(t, h, ids[0], "2026-10-06", 1, 1, true)
			checkPosition(t, h, ids[1], "2026-10-06", 2, 2, false)
			checkPosition(t, h, ids[2], "2026-10-06", 2, 2, true)
			checkPosition(t, h, ids[3], "2026-10-06", 3, 2, true)
			checkPosition(t, h, other, "2026-10-07", 1, 1, true)
			code, page := h.call("staff", "GET", "appointments?day=2026-10-06&status=scheduled&sort=queue&limit=1&offset=1", "", "")
			if code != 200 {
				t.Fatal(code, page)
			}
			row := page["data"].([]any)[0].(map[string]any)
			if row["id"] != ids[2] || row["bookingOrder"] != float64(2) || row["version"] != float64(2) || row["priceMinor"] != float64(10000) || row["visitType"] != "consult" {
				t.Fatal("booking page did not preserve terms and receive the new position", page)
			}
			h.post(path, body, "departure", 200)
			checkPosition(t, h, ids[2], "2026-10-06", 2, 2, true)
			for _, peer := range ids[2:] {
				var count int
				if err := h.db.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='appointment.update' AND resource=?`, peer).Scan(&count); err != nil || count != 1 {
					t.Fatal("shifted booking invalidation duplicated or missing", count, err)
				}
			}
			next := dailyBookingForPatient(t, h, bookingPatient(t, h, "departure-next"), "2026-10-06", 0, "next")
			if next["bookingOrder"] != float64(4) {
				t.Fatal("next booking did not append after the compacted queue", next)
			}
			if action == "arrive" {
				var visits, charges int
				if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&visits); err != nil {
					t.Fatal(err)
				}
				if err := h.db.QueryRow(`SELECT COUNT(*) FROM charges`).Scan(&charges); err != nil || visits != 1 || charges != 0 {
					t.Fatal("attendance replay duplicated the visit or charge", visits, charges, err)
				}
			}
		})
	}
}

func TestBookingDepartureCompactionRollsBackWithCommand(t *testing.T) {
	for _, action := range []string{"cancel", "arrive"} {
		t.Run(action, func(t *testing.T) {
			h, ids, other := bookingDepartureFixture(t)
			if _, err := h.db.Exec(fmt.Sprintf(`CREATE TRIGGER fail_position BEFORE UPDATE OF booking_order ON appointment_booking_positions WHEN NEW.appointment_id=%q BEGIN SELECT RAISE(ABORT,'synthetic position failure'); END`, ids[2])); err != nil {
				t.Fatal(err)
			}
			path, body := bookingDepartureRequest(action, ids[1])
			h.post(path, body, "departure", 500)
			for i, id := range ids {
				checkPosition(t, h, id, "2026-10-06", int64(i+1), 1, true)
			}
			checkPosition(t, h, other, "2026-10-07", 1, 1, true)
			var status string
			if err := h.db.QueryRow(`SELECT status FROM appointments WHERE id=?`, ids[1]).Scan(&status); err != nil || status != "scheduled" {
				t.Fatal(status, err)
			}
			noAttendance(t, h)
			var commands int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM commands WHERE command_key='departure'`).Scan(&commands); err != nil || commands != 0 {
				t.Fatal(commands, err)
			}
		})
	}
}
