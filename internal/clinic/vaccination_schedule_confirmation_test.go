package clinic

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"
)

const scheduleConfirmationCatalog = `{"vaccinationAdministrationFields":[],"vaccinationSchedule":{"nameAr":"الجدول","nameEn":"Schedule","rows":[{"id":"dose-a","nameAr":"تطعيم تجريبي","nameEn":"Synthetic vaccine","doseAr":"أولى","doseEn":"First","age":2,"ageUnit":"months","enabled":true}]}}`

func scheduledConfirmation(t *testing.T) *harness {
	t.Helper()
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,3,'2026-10-06')`, scheduleConfirmationCatalog); err != nil {
		t.Fatal(err)
	}
	return h
}

func TestScheduleConfirmationRevisionsRetainOriginalDoseAndAdministrationTime(t *testing.T) {
	h := scheduledConfirmation(t)
	siteCatalog := strings.Replace(scheduleConfirmationCatalog, `"age":2`, `"site":"الفخذ","age":2`, 1)
	if _, err := h.db.Exec(`UPDATE settings SET value=? WHERE key='clinicalMasterData'`, siteCatalog); err != nil {
		t.Fatal(err)
	}
	id := createScheduledConfirmation(t, h, confirmationBody("Brand", "LOT-1"), "confirm")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	changed := strings.ReplaceAll(siteCatalog, "Synthetic vaccine", "Renamed vaccine")
	changed = strings.ReplaceAll(changed, "الفخذ", "الفم")
	if _, err := h.db.Exec(`UPDATE settings SET value=?,version=4 WHERE key='clinicalMasterData'`, changed); err != nil {
		t.Fatal(err)
	}
	child := h.update("records/"+id, `{"version":1,"reason":"Correct lot","body":{"scheduleDoseId":"dose-a","answers":{"vaccineType":"Corrected product","lotNumber":"LOT-2"}}}`, "correct")
	var raw string
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, child).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["scheduleDose"].(map[string]any)["nameEn"] != "Synthetic vaccine" || body["administeredDate"] != "2026-10-06" || body["administeredAt"] != "2026-10-06T09:00:00Z" || body["lotNumber"] != "LOT-2" {
		t.Fatal("revision changed the original schedule or administration instant", body)
	}
	if body["scheduleDose"].(map[string]any)["site"] != "الفخذ" {
		t.Fatal("revision changed the originally configured vaccination site", body)
	}
	code, out := h.call("staff", "POST", "vaccination-encounters", confirmationBody("Brand", "LOT-3"), "stale-settings")
	if code != 409 {
		t.Fatal("stale schedule confirmation accepted", code, out)
	}
}

func confirmationBody(product, lot string) string {
	return fmt.Sprintf(`{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"scheduleConfirmation":true,"scheduleDoseId":"dose-a","vaccinationSettingsVersion":3,"answers":{"vaccineType":%q,"lotNumber":%q}}}}`, product, lot)
}

func createScheduledConfirmation(t *testing.T, h *harness, body, key string) string {
	t.Helper()
	code, out := h.call("staff", "POST", "vaccination-encounters", body, key)
	if code != 200 {
		t.Fatal(code, out)
	}
	return out["data"].(map[string]any)["history"].(map[string]any)["id"].(string)
}

func TestScheduleConfirmationRequiresProductAndLotAndPreservesCanonicalSnapshot(t *testing.T) {
	h := scheduledConfirmation(t)
	for i, input := range [][2]string{{"", "LOT"}, {"Brand", " "}} {
		code, out := h.call("staff", "POST", "vaccination-encounters", confirmationBody(input[0], input[1]), fmt.Sprint("invalid-", i))
		if code != 400 {
			t.Fatal("incomplete confirmation accepted", code, out)
		}
	}
	id := createScheduledConfirmation(t, h, confirmationBody(" Actual brand ", " LOT-1 "), "confirm")
	var raw string
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["vaccineName"] != "تطعيم تجريبي" || body["vaccineType"] != "Actual brand" || body["lotNumber"] != "LOT-1" || body["administeredDate"] != "2026-10-06" || body["scheduleDoseId"] != "dose-a" || body["scheduleDose"] == nil {
		t.Fatal("confirmation lost its canonical details", body)
	}
	if body["answers"].(map[string]any)["administeredDate"] != "2026-10-06" {
		t.Fatal("saved field answers lost the server administration date", body)
	}
}

func TestScheduleConfirmationRejectsDuplicateAcrossVisitsAndMergedPatientsAndReplays(t *testing.T) {
	h := scheduledConfirmation(t)
	first := createScheduledConfirmation(t, h, confirmationBody("Brand", "LOT-1"), "confirm")
	if replay := createScheduledConfirmation(t, h, confirmationBody("Brand", "LOT-1"), "confirm"); replay != first {
		t.Fatal("receipt replay created another dose")
	}
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Alias','p','2026-10-06'); INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('other-visit','alias','consultation','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',2,'{}','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	body := `{"patientId":"alias","visitId":"other-visit","mode":"administration","history":{"body":{"scheduleConfirmation":true,"scheduleDoseId":"dose-a","vaccinationSettingsVersion":3,"answers":{"vaccineType":"Brand","lotNumber":"LOT-2"}}}}`
	code, out := h.call("staff", "POST", "vaccination-encounters", body, "duplicate")
	if code != 409 || out["error"].(map[string]any)["code"] != "vaccination_already_recorded" {
		t.Fatal("duplicate dose was accepted", code, out)
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM records WHERE kind='vaccination_administration'`).Scan(&count)
	if count != 1 {
		t.Fatal("duplicate rejection changed records", count)
	}
}

func TestScheduleRegistrationOutsideClinicRetainsLocationWithoutInventingAdministration(t *testing.T) {
	h := scheduledConfirmation(t)
	request := `{"patientId":"p","visitId":"v","mode":"history","history":{"body":{"scheduleConfirmation":true,"scheduleDoseId":"dose-a","vaccinationSettingsVersion":3,"answers":{"administrationLocation":"outside","vaccineType":"Hidden draft","lotNumber":"Hidden lot","notes":"Hidden notes"}}}}`
	id := createScheduledConfirmation(t, h, request, "outside")
	var kind, raw string
	if err := h.db.QueryRow(`SELECT kind,body FROM records WHERE id=?`, id).Scan(&kind, &raw); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	answers := body["answers"].(map[string]any)
	if kind != "vaccination_history" || body["administrationLocation"] != "outside" || answers["administrationLocation"] != "outside" || body["scheduleDoseId"] != "dose-a" || body["scheduleDose"] == nil {
		t.Fatal("outside registration lost location or schedule identity", kind, body)
	}
	for _, field := range []string{"vaccineType", "lotNumber", "notes", "administeredAt", "administeredDate"} {
		if body[field] != nil || answers[field] != nil {
			t.Fatal("outside registration retained clinic details or invented an administration time", field, body)
		}
	}
	code, out := h.call("staff", "POST", "vaccination-encounters", confirmationBody("Brand", "LOT"), "clinic-duplicate")
	if code != 409 || out["error"].(map[string]any)["code"] != "vaccination_already_recorded" {
		t.Fatal("clinic dose duplicated outside registration", code, out)
	}
	code, out = h.call("staff", "POST", "vaccination-encounters", request, "outside-duplicate")
	if code != 409 || out["error"].(map[string]any)["code"] != "vaccination_already_recorded" {
		t.Fatal("outside dose duplicated outside registration", code, out)
	}
}

func TestScheduleRegistrationValidatesLocationAndKeepsClinicDetails(t *testing.T) {
	for _, sample := range []struct{ mode, location string }{{"history", ""}, {"history", "clinic"}, {"administration", "outside"}, {"administration", "invalid"}} {
		t.Run(sample.mode+"-"+sample.location, func(t *testing.T) {
			h := scheduledConfirmation(t)
			request := fmt.Sprintf(`{"patientId":"p","visitId":"v","mode":%q,"history":{"body":{"scheduleConfirmation":true,"scheduleDoseId":"dose-a","vaccinationSettingsVersion":3,"answers":{"administrationLocation":%q,"vaccineType":"Brand","lotNumber":"LOT"}}}}`, sample.mode, sample.location)
			code, out := h.call("staff", "POST", "vaccination-encounters", request, "invalid-location")
			if code != 400 {
				t.Fatal("invalid location/mode accepted", code, out)
			}
		})
	}
	h := scheduledConfirmation(t)
	request := strings.Replace(confirmationBody(" Brand ", " LOT "), `"answers":{`, `"answers":{"administrationLocation":"clinic","notes":" Visit notes ",`, 1)
	id := createScheduledConfirmation(t, h, request, "clinic")
	var raw string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["administrationLocation"] != "clinic" || body["vaccineType"] != "Brand" || body["lotNumber"] != "LOT" || body["notes"] != "Visit notes" || body["administeredAt"] != "2026-10-06T09:00:00Z" {
		t.Fatal("clinic registration lost its details", body)
	}
}
