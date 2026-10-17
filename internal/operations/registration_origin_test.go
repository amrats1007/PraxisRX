package operations

import (
	"fmt"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestReceptionRegistrationOriginUsesOriginalArrivalCommand(t *testing.T) {
	for _, origin := range []string{"direct", "booking"} {
		t.Run(origin, func(t *testing.T) {
			h := setup(t)
			stamp := core.Time(h.e.Now())
			body := fmt.Sprintf(`{"patientId":"p","visitType":"consult","priority":"normal","slotAt":%q}`, stamp)
			if origin == "booking" {
				// Free-form source and equal timestamps do not identify direct visits.
				ap := h.post("appointments", fmt.Sprintf(`{"patientId":"p","visitType":"consult","priority":"normal","startAt":%q,"source":"walk-in"}`, stamp), "book", 200)["data"].(map[string]any)
				body = fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, ap["id"])
			}
			visit := h.post("visits", body, "arrival", 200)["data"].(map[string]any)
			if visit["appointmentId"] == "" || visit["appointmentId"] == nil || visit["registrationOrigin"] != origin {
				t.Fatal("internal appointment link lost original entry path", visit)
			}
			if visit["slotAt"] != stamp || visit["arrivedAt"] != stamp {
				t.Fatal("fixture must exercise identical appointment and attendance times", visit)
			}
			replayed := h.post("visits", body, "arrival", 200)["data"].(map[string]any)
			if replayed["id"] != visit["id"] || replayed["registrationOrigin"] != origin {
				t.Fatal("replay changed origin", replayed)
			}
			var count int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM visit_registration_origins WHERE visit_id=? AND origin=?`, visit["id"], origin).Scan(&count); err != nil || count != 1 {
				t.Fatal("origin was not stored exactly once", count, err)
			}
			day := receptionData(t, h, "?attendedOnly=true", "queue.read")
			row := day["rows"].([]any)[0].(map[string]any)
			if row["registrationOrigin"] != origin || row["appointmentId"] != visit["appointmentId"] {
				t.Fatal("queue-only projection lost operational origin", row)
			}
		})
	}
}

func TestReceptionRegistrationOriginSurvivesPreviousDayAndRoomProjection(t *testing.T) {
	h := setup(t)
	direct := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "direct", 200)["data"].(map[string]any)
	booked := booking(t, h, "q", "2026-10-06T13:00:00+03:00", "book")
	room := arrival(t, h, "q", booked, "booked-arrival")
	if _, err := h.db.Exec(`UPDATE visits SET status='in_room' WHERE id=?`, room["id"]); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('origin-room',?,'2026-10-06T09:00:00Z','s')`, room["id"]); err != nil {
		t.Fatal(err)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	day := receptionData(t, h, "?attendedOnly=true&status=previous", "queue.read")
	rows := day["rows"].([]any)
	if len(rows) != 1 {
		t.Fatal(day)
	}
	previous := rows[0].(map[string]any)
	if previous["visitId"] != direct["id"] || previous["registrationOrigin"] != "direct" || previous["arrivedAt"] != direct["arrivedAt"] || previous["slotAt"] != direct["slotAt"] {
		t.Fatal("previous-day projection changed original entry or times", previous)
	}
	occupied := day["room"].(map[string]any)
	if occupied["visitId"] != room["id"] || occupied["registrationOrigin"] != "booking" || occupied["arrivedAt"] != room["arrivedAt"] {
		t.Fatal("room projection lost booking attendance origin", occupied)
	}
}

func TestReceptionExpectedBookingDoesNotInventRegistrationOrigin(t *testing.T) {
	h := setup(t)
	booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	row := receptionData(t, h, "", "queue.read")["rows"].([]any)[0].(map[string]any)
	if row["kind"] != "expected" {
		t.Fatal("unattended booking acquired a registration origin", row)
	}
	if _, present := row["registrationOrigin"]; present {
		t.Fatal("unattended booking acquired a registration origin", row)
	}
	if _, present := row["arrivedAt"]; present {
		t.Fatal("unattended booking acquired attendance", row)
	}
}
