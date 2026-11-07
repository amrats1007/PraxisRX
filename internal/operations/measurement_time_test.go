package operations

import (
	"encoding/json"
	"testing"
	"time"
)

func TestAutomaticMeasurementTimeUsesServerAndReplaysOriginalTime(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","visitType":"consult","priority":"normal","chiefComplaint":"Test","observations":{"weight":{"value":15,"unit":"kg"},"temperature":{"value":37,"unit":"°C","measuredAt":"2026-10-06T08:55:00Z"}}}`
	created := h.post("visits", body, "automatic-arrival", 200)["data"].(map[string]any)
	id := created["id"].(string)
	assertTimes := func(data map[string]any, weight, temperature string) {
		t.Helper()
		values := data["observations"].(map[string]any)
		if values["weight"].(map[string]any)["measuredAt"] != weight || values["temperature"].(map[string]any)["measuredAt"] != temperature {
			t.Fatalf("measurement times: %v", values)
		}
	}
	assertTimes(created, "2026-10-06T09:00:00Z", "2026-10-06T08:55:00Z")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 5, 0, 0, time.UTC) }
	assertTimes(h.post("visits", body, "automatic-arrival", 200)["data"].(map[string]any), "2026-10-06T09:00:00Z", "2026-10-06T08:55:00Z")
	update := `{"version":1,"chiefComplaint":"Test","reason":"Correction","observations":{"weight":{"value":16,"unit":"kg"},"temperature":{"value":37,"unit":"°C","measuredAt":"2026-10-06T08:55:00Z"}}}`
	assertTimes(h.post("visits/"+id+"/observations", update, "automatic-update", 200)["data"].(map[string]any), "2026-10-06T09:05:00Z", "2026-10-06T08:55:00Z")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 10, 0, 0, time.UTC) }
	assertTimes(h.post("visits/"+id+"/observations", update, "automatic-update", 200)["data"].(map[string]any), "2026-10-06T09:05:00Z", "2026-10-06T08:55:00Z")
	var raw string
	if err := h.db.QueryRow(`SELECT observations FROM visits WHERE id=?`, id).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var saved map[string]any
	if err := json.Unmarshal([]byte(raw), &saved); err != nil {
		t.Fatal(err)
	}
	assertTimes(map[string]any{"observations": saved}, "2026-10-06T09:05:00Z", "2026-10-06T08:55:00Z")
	var history string
	if err := h.db.QueryRow(`SELECT observation_history FROM visits WHERE id=?`, id).Scan(&history); err != nil {
		t.Fatal(err)
	}
	var snapshots []map[string]any
	if err := json.Unmarshal([]byte(history), &snapshots); err != nil {
		t.Fatal(err)
	}
	if len(snapshots) != 1 {
		t.Fatalf("history count: %d", len(snapshots))
	}
	assertTimes(snapshots[0], "2026-10-06T09:00:00Z", "2026-10-06T08:55:00Z")
}

func TestExplicitInvalidMeasurementTimesStillRejected(t *testing.T) {
	for _, stamp := range []string{"2026-10-06T09:00:01Z", "invalid", "   "} {
		t.Run(stamp, func(t *testing.T) {
			h := setup(t)
			obs := `{"weight":{"value":15,"unit":"kg","measuredAt":` + string(mustJSON(t, stamp)) + `}}`
			h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","observations":`+obs+`}`, "bad-time", 400)
			created := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "empty-arrival", 200)["data"].(map[string]any)
			h.post("visits/"+created["id"].(string)+"/observations", `{"version":1,"observations":`+obs+`}`, "bad-update-time", 400)
		})
	}
}

func mustJSON(t *testing.T, value any) []byte {
	t.Helper()
	b, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return b
}
