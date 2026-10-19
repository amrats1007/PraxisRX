package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"testing"
)

func TestPreparationAdmitsIndependentIntakeOperations(t *testing.T) {
	h := setup(t)
	saved := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","observations":{}}`, "independent-preparation-visit", 200)["data"].(map[string]any)
	id := saved["id"].(string)
	for _, permission := range []string{"visits.intake.create", "visits.intake.delete"} {
		r := httptest.NewRequest("GET", "/api/v1/staff/reception/visits/"+id+"/preparation", nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{permission}}))
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("%s: %d %s", permission, w.Code, w.Body.String())
		}
	}
}

func TestTypedMeasurementsLinkedValuesAndHistoricalPreservation(t *testing.T) {
	h := setup(t)
	definitions := `{"fields":[{"key":"chiefComplaint","required":true},{"key":"note","nameAr":"ملاحظة","nameEn":"Note","type":"text","linkedFields":[{"key":"method","nameAr":"طريقة","nameEn":"Method","type":"select","required":true,"options":[{"value":"manual","nameAr":"يدوي","nameEn":"Manual"}]},{"key":"confirmed","nameAr":"مؤكد","nameEn":"Confirmed","type":"boolean"}]}]}`
	if _, err := h.db.Exec(`UPDATE settings SET value=? WHERE key='vitals'`, definitions); err != nil {
		t.Fatal(err)
	}
	saved := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","chiefComplaint":"Synthetic complaint","observations":{"note":{"value":"Observed","unit":"","measuredAt":"2026-10-06T08:00:00Z","linkedValues":{"method":"manual","confirmed":false}}}}`, "typed-arrival", 200)["data"].(map[string]any)
	id := saved["id"].(string)
	values := saved["observations"].(map[string]any)
	note := values["note"].(map[string]any)
	if note["value"] != "Observed" || note["linkedValues"].(map[string]any)["confirmed"] != false {
		t.Fatal(values)
	}
	for name, linked := range map[string]string{"missing": `{}`, "wrong-option": `{"method":"other"}`, "wrong-type": `{"method":"manual","confirmed":"false"}`, "forged": `{"method":"manual","forged":1}`} {
		h.post("visits/"+id+"/observations", `{"version":1,"reason":"Correction","chiefComplaint":"Synthetic complaint","observations":{"note":{"value":"Revised","unit":"","measuredAt":"2026-10-06T08:00:00Z","linkedValues":`+linked+`}}}`, "invalid-typed-"+name, 400)
	}
	h.db.Exec(`UPDATE settings SET value='{"fields":[{"key":"chiefComplaint","required":true}]}' WHERE key='vitals'`)
	h.post("visits/"+id+"/observations", `{"version":1,"reason":"Preserve historical values","chiefComplaint":"Revised complaint","observations":`+core.JSON(values)+`}`, "preserve-retired-measurement", 200)
}
