package operations

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestBindingListShowsPatientContactOnlyWithRegistryRead(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET phone='01000000009',address='Synthetic Street 9',dob_estimated=1 WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	list := func(permissions ...string) []any {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/v1/staff/bindings?guardianId=g", nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		var out map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		rows := out["data"].([]any)
		if len(rows) == 0 {
			t.Fatal("binding missing", out)
		}
		return rows
	}
	for _, raw := range list("guardians.manage", "patients.read") {
		row := raw.(map[string]any)
		if row["patientId"] == "p" && (row["patientPhone"] != "01000000009" || row["patientAddress"] != "Synthetic Street 9") {
			t.Fatal("linked patient contact missing", row)
		}
		if row["patientId"] == "p" && row["patientDobEstimated"] != float64(1) {
			t.Fatal("linked patient needs its estimated birth date flag", row)
		}
	}
	for _, raw := range list("guardians.manage") {
		row := raw.(map[string]any)
		if _, ok := row["patientPhone"]; ok {
			t.Fatal("contact disclosed without registry read", row)
		}
		if _, ok := row["patientAddress"]; ok {
			t.Fatal("contact disclosed without registry read", row)
		}
	}
}
