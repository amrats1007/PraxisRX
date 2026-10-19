package operations

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/measurements"
)

func TestProtectedMeasurementsCaptureWithoutGrowthBusiness(t *testing.T) {
	h := setup(t)
	raw, err := measurements.EnsureSystemDefinitions(json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = h.db.Exec(`UPDATE settings SET value=? WHERE key='vitals'`, string(raw)); err != nil {
		t.Fatal(err)
	}
	values := `{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:55:00Z"},"height":{"value":100,"unit":"cm","posture":"standing","measuredAt":"2026-10-06T08:55:00Z"},"headCircumference":{"value":48,"unit":"cm","measuredAt":"2026-10-06T08:55:00Z"},"bmi":{"value":19.5,"unit":"kg/m²","measuredAt":"2026-10-06T08:55:00Z"}}`
	visit := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","chiefComplaint":"Test","observations":`+values+`}`, "ordinary-fixed-values", 200)["data"].(map[string]any)
	got := visit["observations"].(map[string]any)
	if len(got) != 4 || got["bmi"].(map[string]any)["value"] != 19.5 {
		t.Fatalf("ordinary measurements were changed or calculated: %v", got)
	}
	for _, tc := range []struct{ method, path string }{
		{"POST", "/staff/visits/v/measurement-sets"},
		{"GET", "/staff/visits/v/measurement-events"},
		{"POST", "/staff/measurement-events/e/corrections"},
		{"POST", "/staff/measurement-events/e/void"},
	} {
		if _, pattern := h.mux.Handler(httptest.NewRequest(tc.method, "/api/v1"+tc.path, nil)); pattern != "" {
			t.Errorf("retired event endpoint still registered: %s", pattern)
		}
	}
}
