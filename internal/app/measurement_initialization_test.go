package app

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
)

func TestMissingMeasurementSettingsExposeUnsavedDefaults(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "measurement-admin", "staff", []string{"settings.manage", "visits.intake"})
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","priceMinor":5000,"enabled":true}]}','now')`)
	response := fileJSON(t, a, admin, "GET", "/api/v1/staff/settings", "", "")
	fileStatus(t, response, 200)
	settings := fileData(t, response)
	value, ok := settings["vitals"].(map[string]any)
	if !ok {
		t.Fatal("missing unsaved measurement baseline", settings)
	}
	if settings["_versions"].(map[string]any)["vitals"] != float64(0) {
		t.Fatal("baseline was presented as saved", settings)
	}
	assertMeasurementBaseline(t, value["fields"])
	response = fileJSON(t, a, admin, "GET", "/api/v1/staff/reception/intake-settings", "", "")
	fileStatus(t, response, 200)
	assertMeasurementBaseline(t, fileData(t, response)["fields"])
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM settings WHERE key='vitals'`).Scan(&count); err != nil || count != 0 {
		t.Fatal("read persisted unsaved defaults", count, err)
	}
}

func assertMeasurementBaseline(t *testing.T, fields any) {
	t.Helper()
	got := map[string]bool{}
	for _, field := range fields.([]any) {
		f := field.(map[string]any)
		got[f["key"].(string)] = f["required"] == true
	}
	want := map[string]bool{"chiefComplaint": true, "weight": true, "height": false, "headCircumference": false, "bmi": false}
	if !reflect.DeepEqual(got, want) {
		t.Fatal("wrong baseline requirements", got)
	}
}

func TestFirstMeasurementSavePersistsGeneratedKeysAndReplays(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "first-measurement-admin", "staff", []string{"settings.manage", "settings.create"})
	baseline, err := measurements.EnsureSystemDefinitions(nil)
	if err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(baseline, &value); err != nil {
		t.Fatal(err)
	}
	value["fields"] = append(value["fields"].([]any), map[string]any{"key": "", "nameAr": "درجة إضافية", "nameEn": "Additional score", "type": "number", "unit": "points", "required": true})
	body := core.JSON(map[string]any{"version": 0, "value": value})
	response := fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/vitals", "first-measurement", body)
	fileStatus(t, response, 200)
	saved := fileData(t, response)
	fields := saved["value"].(map[string]any)["fields"].([]any)
	if saved["version"] != float64(1) || len(fields) != 6 || !strings.HasPrefix(fields[5].(map[string]any)["key"].(string), "measurement_") {
		t.Fatal("measurement not durably assigned", saved)
	}
	replay := fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/vitals", "first-measurement", body)
	fileStatus(t, replay, 200)
	if core.JSON(fileData(t, replay)) != core.JSON(saved) {
		t.Fatal("replay generated another measurement")
	}
	read := fileJSON(t, a, admin, "GET", "/api/v1/staff/settings", "", "")
	fileStatus(t, read, 200)
	if core.JSON(fileData(t, read)["vitals"]) != core.JSON(saved["value"]) {
		t.Fatal("saved measurement disappeared on reload")
	}
}

func TestNewPatientVisitRegistersBeforeFirstMeasurementSave(t *testing.T) {
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	staff := fileActor(t, a, "first-visit-reception", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","priceMinor":5000,"enabled":true}]}','now')`)
	patientBody := `{"name":"Synthetic first patient","dob":"2023-01-01","gender":"female","phone":"01012345678","address":"Synthetic address"}`
	patient := fileJSON(t, a, staff, "POST", "/api/v1/staff/patients", "first-patient", patientBody)
	fileStatus(t, patient, 200)
	patientID := fileData(t, patient)["id"].(string)
	body := core.JSON(map[string]any{"patientId": patientID, "visitType": "consult", "priority": "normal", "paymentMode": "later", "observations": map[string]any{}})
	visit := fileJSON(t, a, staff, "POST", "/api/v1/staff/visits", "first-visit", body)
	fileStatus(t, visit, 200)
	visitID := fileData(t, visit)["id"].(string)
	fileStatus(t, fileJSON(t, a, staff, "POST", "/api/v1/staff/patients", "first-patient", patientBody), 200)
	fileStatus(t, fileJSON(t, a, staff, "POST", "/api/v1/staff/visits", "first-visit", body), 200)
	for _, table := range []string{"patients", "appointments", "visits"} {
		var count int
		if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 1 {
			t.Fatal("retry duplicated a record", table, count, err)
		}
	}
	preparation := fileJSON(t, a, staff, "GET", "/api/v1/staff/reception/visits/"+visitID+"/preparation", "", "")
	fileStatus(t, preparation, 200)
	intake := fileData(t, preparation)["intake"].(map[string]any)
	assertMeasurementBaseline(t, intake["fields"])
	if core.JSON(intake["requirements"]) != `["chiefComplaint","weight"]` {
		t.Fatal("default requirements were lost", intake)
	}
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM settings WHERE key='vitals'`).Scan(&count); err != nil || count != 0 {
		t.Fatal("registration marked unsaved configuration as saved", count, err)
	}
}

func TestInvalidSavedMeasurementSettingsAreNotReplacedByDefaults(t *testing.T) {
	a := testApp(t)
	staff := fileActor(t, a, "invalid-measurements", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO settings(key,value,version,updated_at) VALUES('vitals','{"fields":[]}',3,'retained'),('schedule','{"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","priceMinor":5000,"enabled":true}]}',1,'now')`)
	response := fileJSON(t, a, staff, "GET", "/api/v1/staff/reception/intake-settings", "", "")
	fileStatus(t, response, 409)
	if !strings.Contains(response.Body.String(), `"code":"invalid_vitals"`) {
		t.Fatal("invalid saved configuration was hidden", response.Body.String())
	}
	var raw string
	var version int
	if err := a.Engine.DB.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&raw, &version); err != nil || raw != `{"fields":[]}` || version != 3 {
		t.Fatal("saved configuration was rewritten", raw, version, err)
	}
}
