package operations

import (
	"encoding/json"
	"testing"
)

func TestRoomEntryOptionalMeasurementsPolicy(t *testing.T) {
	for _, tc := range []struct {
		name, policy, complaint, observations, wantCode string
		wantStatus                                      int
		wantReady                                       bool
	}{
		{"default requires measurements", "", "Cough", `{}`, "intake_incomplete", 409, false},
		{"disabled requires measurements", `false`, "Cough", `{}`, "intake_incomplete", 409, false},
		{"enabled defers measurements", `true`, "Cough", `{}`, "", 200, true},
		{"enabled still requires complaint", `true`, "", `{}`, "intake_incomplete", 409, false},
		{"enabled rejects invalid recorded measurement", `true`, "Cough", `{"weight":{"value":-1,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}`, "invalid_weight", 400, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
			if _, err := h.db.Exec(`UPDATE visits SET requirements='["chiefComplaint","weight","temperature"]',chief_complaint=?,observations=? WHERE id='v'`, tc.complaint, tc.observations); err != nil {
				t.Fatal(err)
			}
			if tc.policy != "" {
				if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.allowRoomEntryWithoutMeasurements',json(?)) WHERE key='vitals'`, tc.policy); err != nil {
					t.Fatal(err)
				}
			}
			day := receptionData(t, h, "", "queue.read")
			readiness := day["rows"].([]any)[0].(map[string]any)["readiness"].(map[string]any)
			if readiness["canEnterRoom"] != tc.wantReady {
				t.Errorf("entry eligibility = %v, want %v", readiness, tc.wantReady)
			}
			if readiness["preparationStatus"] == "complete" {
				t.Fatal("missing measurements were marked complete", readiness)
			}
			result := h.post("visits/v/room-entry", `{"version":1}`, "entry", tc.wantStatus)
			if tc.wantCode != "" && result["error"].(map[string]any)["code"] != tc.wantCode {
				t.Fatal(result)
			}
			var required, stored string
			var sessions int
			if err := h.db.QueryRow(`SELECT requirements,observations FROM visits WHERE id='v'`).Scan(&required, &stored); err != nil {
				t.Fatal(err)
			}
			if required != `["chiefComplaint","weight","temperature"]` || stored != tc.observations {
				t.Fatal("room entry rewrote intake", required, stored)
			}
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE visit_id='v'`).Scan(&sessions); err != nil {
				t.Fatal(err)
			}
			if (sessions == 1) != (tc.wantStatus == 200) {
				t.Fatal("room session did not match admission result", sessions)
			}
		})
	}
}

func TestRoomEntryRechecksCurrentMeasurementPolicyForExistingVisit(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	if _, err := h.db.Exec(`UPDATE visits SET requirements='["chiefComplaint","weight"]',chief_complaint='Cough',observations='{}' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
	for _, enabled := range []bool{true, false} {
		raw, _ := json.Marshal(enabled)
		if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.allowRoomEntryWithoutMeasurements',json(?)) WHERE key='vitals'`, string(raw)); err != nil {
			t.Fatal(err)
		}
		day := receptionData(t, h, "", "queue.read")
		readiness := day["rows"].([]any)[0].(map[string]any)["readiness"].(map[string]any)
		if readiness["canEnterRoom"] != enabled {
			t.Errorf("readiness did not refresh policy: %v", readiness)
		}
	}
	h.post("visits/v/room-entry", `{"version":1}`, "entry-after-disabled", 409)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.allowRoomEntryWithoutMeasurements',json('true')) WHERE key='vitals'`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/v/room-entry", `{"version":1}`, "entry-after-enabled", 200)
	h.post("visits/v/room-entry", `{"version":1}`, "entry-after-enabled", 200)
	var sessions int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions`).Scan(&sessions); err != nil || sessions != 1 {
		t.Fatal("replay duplicated admission", sessions, err)
	}
}
