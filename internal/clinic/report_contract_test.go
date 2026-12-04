package clinic

import (
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestReportContractSeparatesUnresolvedBookingsAndMissingDenominators(t *testing.T) {
	h := setup(t)
	for _, status := range []string{"arrived", "no_show", "scheduled", "cancelled"} {
		_, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES(?,'p','2026-10-06T08:00:00Z','2026-10-06T08:20:00Z','consult','normal','staff',1000,?,'s','2026-10-06T08:00:00Z')`, status, status)
		if err != nil {
			t.Fatal(err)
		}
	}
	code, envelope := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, envelope)
	}
	data := envelope["data"].(map[string]any)
	metrics, ok := data["metricResults"].(map[string]any)
	if !ok {
		t.Fatal("missing canonical report metrics", data)
	}
	rate := metrics["noShowRate"].(map[string]any)
	if rate["value"] != 0.5 || rate["denominator"] != float64(2) || rate["sampleCount"] != float64(4) || rate["unknownCount"] != float64(1) {
		t.Fatal("resolved booking rate or provenance wrong", rate)
	}
	wait := metrics["queue.averageWaitMinutes"].(map[string]any)
	if wait["value"] != nil || wait["availability"] != "no_denominator" || wait["denominator"] != float64(0) {
		t.Fatal("empty waiting sample disguised as zero", wait)
	}
	meta := data["metadata"].(map[string]any)
	if meta["timezone"] != "Africa/Cairo" || meta["scope"] != "all_matching_rows" || meta["snapshotAt"] != data["asOf"] {
		t.Fatal(meta)
	}
	if len(data["metricDictionary"].([]any)) < 25 {
		t.Fatal("metric dictionary incomplete")
	}
	code, empty := h.call("staff", "GET", "reports?from=2026-10-07&to=2026-10-07", "", "")
	if code != 200 {
		t.Fatal(code, empty)
	}
	zero := empty["data"].(map[string]any)["metricResults"].(map[string]any)["noShowRate"].(map[string]any)
	if zero["value"] != nil || zero["availability"] != "no_denominator" {
		t.Fatal(zero)
	}
}

func TestReportContractProjectsMetricValuesByApplication(t *testing.T) {
	h := setup(t)
	data, err := ReportData(t.Context(), h.e, "2026-10-06", "2026-10-06")
	if err != nil {
		t.Fatal(err)
	}
	out := projectReportApplications(core.Actor{ApplicationLevels: map[string]int{"report-visits": 1}}, data)
	metrics, ok := out["metricResults"].(map[string]any)
	if !ok {
		t.Fatal("authorized metric contract missing", out)
	}
	if metrics["visits"] == nil || metrics["financial.chargesMinor"] != nil || metrics["queue.averageWaitMinutes"] != nil {
		t.Fatal("metric projection leaked another application", metrics)
	}
}

func TestReportViewRequiresItsManagedApplication(t *testing.T) {
	h := setup(t)
	actor := core.Actor{
		ID: "s", Portal: "staff", Permissions: []string{"*"},
		ApplicationLevels: map[string]int{"report-visits": 1},
	}
	for view, want := range map[string]int{"visits": 200, "summary": 200, "finance": 403, "clinical": 403} {
		r := httptest.NewRequest("GET", "/api/v1/staff/reports?view="+view, nil)
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r.WithContext(core.WithActor(r.Context(), actor)))
		if w.Code != want {
			t.Errorf("view %s: wanted HTTP %d, got %d with %s", view, want, w.Code, w.Body)
		}
	}
}
