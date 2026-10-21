package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestInitialSavedClinicalCommandsRefreshOnlyEligibleBoundPatient(t *testing.T) {
	for _, test := range []struct{ name, path, body, action string }{
		{"record", "records", `{"patientId":"child","kind":"note","body":{"text":"initial visible note"}}`, "record.visibility.changed"},
		{"profile", "clinical-profiles", `{"patientId":"child","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[]}}`, "record.visibility.changed"},
		{"external", "external-results", `{"patientId":"child","name":"CBC","category":"lab","result":{"text":"initial visible result"}}`, "external.visibility.changed"},
		{"vaccination", "vaccinations", `{"patientId":"child","productId":"vaccine-product","quantity":1,"discrepancyReason":"externally supplied dose","body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`, "record.visibility.changed"},
	} {
		t.Run(test.name, func(t *testing.T) {
			a, doctor, _ := fileFixture(t)
			if test.name == "vaccination" {
				execFixture(t, a, `INSERT INTO stock_products(id,name,unit,units_per_container,created_at) VALUES('vaccine-product','Vaccine','dose',1,?)`, core.Now())
			}
			out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/"+test.path, "initial", test.body)
			fileStatus(t, out, 200)
			g := core.Actor{ID: "guardian", Portal: "guardian"}
			events, _, err := a.eventList(t.Context(), g, 0)
			if err != nil || len(events) != 1 || events[0].Action != test.action || events[0].Resource != "child" {
				t.Fatalf("initial saved event=%+v err=%v", events, err)
			}
			var record string
			if test.name == "external" || test.name == "vaccination" {
				record = fileData(t, out)["recordId"].(string)
			} else {
				record = fileData(t, out)["id"].(string)
			}
			execFixture(t, a, `UPDATE records SET restricted=1 WHERE id=?`, record)
			events, _, err = a.eventList(t.Context(), g, 0)
			if err != nil || len(events) != 0 {
				t.Fatalf("private initial event=%+v err=%v", events, err)
			}
			execFixture(t, a, `UPDATE records SET restricted=0 WHERE id=?`, record)
			execFixture(t, a, `UPDATE bindings SET verified_at='' WHERE id='binding'`)
			events, _, err = a.eventList(t.Context(), g, 0)
			if err != nil || len(events) != 0 {
				t.Fatalf("unverified initial event=%+v err=%v", events, err)
			}
		})
	}
}
