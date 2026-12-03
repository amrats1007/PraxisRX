package operations

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/measurements"
)

func TestIntakeSettingsProjectsCurrentConfigurationWithoutOtherSettings(t *testing.T) {
	h := setup(t)
	fields := `{"fields":[{"key":"chiefComplaint","nameAr":"الشكوى","nameEn":"Complaint","required":true},{"key":"pulse","nameAr":"النبض","nameEn":"Pulse","unit":"bpm","required":true},{"key":"score","nameAr":"الدرجة","nameEn":"Score","unit":"points","required":false,"excludeFromComparison":true}],"private":"hidden"}`
	if _, err := h.db.Exec(`UPDATE settings SET value=? WHERE key='vitals'`, fields); err != nil {
		t.Fatal(err)
	}
	for _, permissions := range [][]string{{"visits.intake"}, {"queue.manage"}} {
		r := httptest.NewRequest("GET", "/api/v1/staff/reception/intake-settings", nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		if permissions[0] != "visits.intake" {
			if w.Code != 403 {
				t.Fatal(w.Code, w.Body.String())
			}
			continue
		}
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var out struct {
			Data map[string]json.RawMessage `json:"data"`
		}
		json.Unmarshal(w.Body.Bytes(), &out)
		if len(out.Data) != 2 || out.Data["fields"] == nil || out.Data["visitTypes"] == nil {
			t.Fatal(w.Body.String())
		}
		var got []map[string]any
		json.Unmarshal(out.Data["fields"], &got)
		if len(got) != 3 || got[1]["key"] != "pulse" || got[1]["required"] != true || len(got[1]) != 5 || got[2]["excludeFromComparison"] != true {
			t.Fatal(got)
		}
		var kinds []map[string]any
		json.Unmarshal(out.Data["visitTypes"], &kinds)
		if len(kinds) != 1 || len(kinds[0]) != 2 || kinds[0]["priceMinor"] != nil {
			t.Fatal(kinds)
		}
	}
	// Changes are read on the next request; removed measurements are not synthesized.
	h.db.Exec(`UPDATE settings SET value='{"fields":[{"key":"chiefComplaint","required":true}]}' WHERE key='vitals'`)
	code, out := h.call("staff", "GET", "reception/intake-settings", "", "")
	if code != 200 || len(out["data"].(map[string]any)["fields"].([]any)) != 1 {
		t.Fatal(code, out)
	}
}

func TestNewVisitUsesFixedMeasurementRequirement(t *testing.T) {
	for _, tc := range []struct {
		name       string
		required   bool
		wantStatus int
	}{
		{"required weight", true, 409},
		{"optional weight", false, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			settings := measurements.DefaultSettings()
			for i := range settings.Fields {
				if settings.Fields[i].Key == "weight" {
					settings.Fields[i].Required = tc.required
				}
			}
			if _, err := h.db.Exec(`UPDATE settings SET value=? WHERE key='vitals'`, core.JSON(settings)); err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value, '$.visitTypes[0].requiredFields', json('[]')) WHERE key='schedule'`); err != nil {
				t.Fatal(err)
			}
			visit := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","chiefComplaint":"Synthetic complaint","observations":{}}`, "arrive-with-fixed-requirement", 200)["data"].(map[string]any)
			result := h.post("visits/"+visit["id"].(string)+"/room-entry", `{"version":1}`, "enter-with-fixed-requirement", tc.wantStatus)
			if tc.required && result["error"].(map[string]any)["code"] != "intake_incomplete" {
				t.Fatal(result)
			}
		})
	}
}

func TestConfiguredIntakeRequirementsAgreeWithPreparationAndRoomEntry(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE settings SET value='{"fields":[{"key":"chiefComplaint","required":true},{"key":"pulse","nameAr":"النبض","nameEn":"Pulse","unit":"bpm","required":true},{"key":"height","nameAr":"الطول","nameEn":"Height","unit":"cm","required":false,"defaultPosture":"recumbent"}]}' WHERE key='vitals'`)
	h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].requiredFields',json('["height"]')) WHERE key='schedule'`)
	saved := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","chiefComplaint":"Synthetic complaint","observations":{}}`, "arrive-configured", 200)["data"].(map[string]any)
	id := saved["id"].(string)
	var required []string
	json.Unmarshal([]byte(core.JSON(saved["requirements"])), &required)
	if !reflect.DeepEqual(required, []string{"chiefComplaint", "pulse", "height"}) {
		t.Fatal(required)
	}
	code, out := h.call("staff", "GET", "reception/visits/"+id+"/preparation", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	intake := out["data"].(map[string]any)["intake"].(map[string]any)
	if !reflect.DeepEqual(intake["requirements"], saved["requirements"]) || len(intake["fields"].([]any)) != 3 {
		t.Fatal(intake)
	}
	if intake["fields"].([]any)[2].(map[string]any)["defaultPosture"] != "recumbent" {
		t.Fatal("preparation lost the height posture default")
	}
	settingsCode, settings := h.call("staff", "GET", "reception/intake-settings", "", "")
	if settingsCode != 200 || settings["data"].(map[string]any)["fields"].([]any)[2].(map[string]any)["defaultPosture"] != "recumbent" {
		t.Fatal("registration lost the height posture default", settings)
	}
	blocked := h.post("visits/"+id+"/room-entry", `{"version":1}`, "enter-incomplete", 409)
	if blocked["error"].(map[string]any)["code"] != "intake_incomplete" {
		t.Fatal(blocked)
	}
	h.post("visits/"+id+"/observations", `{"version":1,"reason":"Complete required measurements","chiefComplaint":"Synthetic complaint","observations":{"pulse":{"value":90,"unit":"bpm","measuredAt":"2026-10-06T08:00:00Z"},"height":{"value":100,"unit":"cm","posture":"standing","measuredAt":"2026-10-06T08:00:00Z"}}}`, "complete-configured", 200)
	h.post("visits/"+id+"/room-entry", `{"version":2}`, "enter-complete", 200)
}
