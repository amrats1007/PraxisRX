package operations

import (
	"fmt"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestExtendingCutoffAfterSameDayClosureAllowsCurrentDateArrivals(t *testing.T) {
	for _, cutoff := range []struct {
		name, closesAt, beforeBoundary, boundary, wantBoundary string
		nextDay                                                bool
	}{
		{"later same day", "18:00", "2026-10-26T17:59:59+03:00", "2026-10-26T18:00:00+03:00", "2026-10-26T15:00:00Z", false},
		{"same time next day", "14:52", "2026-10-27T14:51:59+03:00", "2026-10-27T14:52:00+03:00", "2026-10-27T11:52:00Z", true},
		{"six next day", "06:00", "2026-10-27T05:59:59+03:00", "2026-10-27T06:00:00+03:00", "2026-10-27T03:00:00Z", true},
	} {
		for _, mode := range []string{"direct", "daily booking", "timed booking"} {
			t.Run(cutoff.name+"/"+mode, func(t *testing.T) {
				h := setup(t)
				setWorkdayClock(t, h, "2026-10-26T13:00:00+03:00")
				setCutoff := func(closesAt string, nextDay bool) {
					t.Helper()
					if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json(?)),version=version+1 WHERE key='schedule'`, core.JSON(map[string]any{"closesAt": closesAt, "closesNextDay": nextDay})); err != nil {
						t.Fatal(err)
					}
				}
				setCutoff("06:00", true)
				originalPatient := bookingPatient(t, h, "original-closed-patient")
				previous := h.post("visits", core.JSON(map[string]any{"patientId": originalPatient, "visitType": "consult", "priority": "normal"}), "original-visit", 200)["data"].(map[string]any)
				previousID := previous["id"].(string)
				arrivalBodies := make([]string, 0, 2)
				for _, patient := range []string{"p", "q"} {
					body := core.JSON(map[string]any{"patientId": patient, "visitType": "consult", "priority": "normal"})
					switch mode {
					case "daily booking":
						booked := h.post("appointments", core.JSON(map[string]any{"patientId": patient, "day": "2026-10-26", "visitType": "consult", "priority": "normal", "source": "phone"}), "book-"+patient, 200)["data"].(map[string]any)
						// Attending the first daily booking renumbers the remaining
						// booking, so its optional appointment version is omitted.
						body = core.JSON(map[string]any{"patientId": patient, "appointmentId": booked["id"]})
					case "timed booking":
						id := booking(t, h, patient, "2026-10-26T15:00:00+03:00", "book-"+patient)
						body = core.JSON(map[string]any{"patientId": patient, "appointmentId": id, "appointmentVersion": 1})
					}
					arrivalBodies = append(arrivalBodies, body)
				}

				setWorkdayClock(t, h, "2026-10-26T14:52:00+03:00")
				setCutoff("14:52", false)
				day := receptionData(t, h, "?attendedOnly=true", "*")
				if len(day["rows"].([]any)) != 0 {
					t.Fatal("same-day cutoff did not close the original visit", day)
				}
				assertClosed := func(id, closedAt string) {
					t.Helper()
					code, out := h.call("staff", "GET", "visits?id="+id, "", "")
					if code != 200 {
						t.Fatal(code, out)
					}
					visit := out["data"].([]any)[0].(map[string]any)
					if visit["lifecycle"] != "closed" || visit["status"] != "waiting" || visit["closedAt"] != closedAt || visit["workdayDay"] != "2026-10-26" {
						t.Fatal("closure changed visit history", visit)
					}
				}
				assertClosed(previousID, "2026-10-26T11:52:00Z")
				h.post("visits", arrivalBodies[0], "blocked-before-extension", 409)

				setWorkdayClock(t, h, "2026-10-26T14:53:00+03:00")
				setCutoff(cutoff.closesAt, cutoff.nextDay)
				// The command itself must reconcile the new cutoff; no read or restart is required.
				first := h.post("visits", arrivalBodies[0], "arrival-after-extension", 200)["data"].(map[string]any)
				day = receptionData(t, h, "?attendedOnly=true", "*")
				if day["day"] != "2026-10-26" || day["nextDayAt"] != cutoff.wantBoundary || len(day["rows"].([]any)) != 1 {
					t.Fatal("extended cutoff did not restore the current visit date", day)
				}
				assertClosed(previousID, "2026-10-26T11:52:00Z")

				setWorkdayClock(t, h, cutoff.beforeBoundary)
				second := h.post("visits", arrivalBodies[1], "arrival-before-new-cutoff", 200)["data"].(map[string]any)
				for _, visit := range []map[string]any{first, second} {
					var operatingDay string
					if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id=?`, visit["id"]).Scan(&operatingDay); err != nil || operatingDay != "2026-10-26" {
						t.Fatal("extended arrivals lost their original booking date", operatingDay, err)
					}
				}
				day = receptionData(t, h, "?attendedOnly=true", "*")
				if len(day["rows"].([]any)) != 2 {
					t.Fatal("arrivals closed before the extended deadline", day)
				}

				setWorkdayClock(t, h, cutoff.boundary)
				day = receptionData(t, h, "?attendedOnly=true", "*")
				if len(day["rows"].([]any)) != 0 {
					t.Fatal("extended arrivals remained open at their deadline", day)
				}
				assertClosed(previousID, "2026-10-26T11:52:00Z")
				assertClosed(fmt.Sprint(first["id"]), cutoff.wantBoundary)
				assertClosed(fmt.Sprint(second["id"]), cutoff.wantBoundary)
			})
		}
	}
}
