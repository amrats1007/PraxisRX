package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"strconv"
	"testing"
	"time"
)

func TestVisitVaccinationAdministrationIsDistinctFromHistoricalDocumentation(t *testing.T) {
	h := setup(t)
	request := `{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"answers":{"vaccineName":"Given during visit","administeredDate":"2026-10-06","doseAmount":0.5,"doseUnit":"ml"}}}}`
	code, out := h.call("staff", "POST", "vaccination-encounters", request, "visit-dose")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	given := data["history"].(map[string]any)
	body := given["body"].(map[string]any)
	if given["kind"] != "vaccination_administration" || given["visitId"] != "v" || body["administeredAt"] != "2026-10-06T09:00:00Z" {
		t.Fatal("visit dose was recorded as historical", given)
	}
	for _, item := range body["fields"].([]any) {
		id := item.(map[string]any)["id"]
		if id == "source" || id == "evidenceNote" {
			t.Fatal("visit administration retained historical source fields", body)
		}
	}
	if _, ok := data["next"]; ok {
		t.Fatal("retired next vaccination returned", data)
	}
	code, replay := h.call("staff", "POST", "vaccination-encounters", request, "visit-dose")
	if code != 200 || replay["data"].(map[string]any)["history"].(map[string]any)["id"] != given["id"] {
		t.Fatal("duplicate dose created", code, replay)
	}
	for _, input := range []string{
		`{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"answers":{"vaccineName":"Given","administeredDate":"2026-10-06"}}},"next":{"body":{"answers":{"vaccineName":"Retired next dose"}}}}`,
		`{"patientId":"p","mode":"administration","history":{"body":{"answers":{"vaccineName":"No visit","administeredDate":"2026-10-06"}}}}`,
		`{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"answers":{"vaccineName":"Past dose","administeredDate":"2026-10-05"}}}}`,
		`{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"answers":{"vaccineName":"Invalid dose","administeredDate":"2026-10-06","doseAmount":-1,"doseUnit":"ml"}}}}`,
	} {
		code, out = h.call("staff", "POST", "vaccination-encounters", input, core.ID())
		if code != 400 {
			t.Fatal("current administration accepted historical or unlinked dose", code, out)
		}
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM records WHERE kind='vaccination_administration'`).Scan(&count)
	if count != 1 {
		t.Fatal("rejected administration left a record", count)
	}
	code, out = h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	vaccinations := out["data"].(map[string]any)["vaccinations"].(map[string]any)
	if vaccinations["clinicAdministrations"] != float64(1) || vaccinations["historyEntries"] != float64(0) {
		t.Fatal("visit administration missing or counted as historical", vaccinations)
	}
	breakdown := vaccinations["byProduct"].([]any)
	if len(breakdown) != 1 {
		t.Fatal("visit administration missing from clinical breakdown", breakdown)
	}
	row := breakdown[0].(map[string]any)
	if row["vaccineName"] != "Given during visit" || row["doseAmount"] != 0.5 || row["doseUnit"] != "ml" || row["administrations"] != float64(1) || row["units"] != nil || row["productId"] != nil {
		t.Fatal("visit administration breakdown lost clinical details or fabricated stock usage", row)
	}
	var movements int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name='stock_movements'`).Scan(&movements); err != nil {
		t.Fatal(err)
	}
	if movements != 0 {
		t.Fatal("visit administration altered stock", movements)
	}
}

func TestVisitVaccinationAdministrationConfigurationAndCorrectionKeepOriginalTime(t *testing.T) {
	h := setup(t)
	catalog := `{"vaccinationAdministrationFields":[{"id":"vaccineName","nameAr":"اسم التطعيم","nameEn":"Vaccine name","type":"text","required":true,"enabled":true},{"id":"route","nameAr":"الطريقة","nameEn":"Route","type":"select","required":true,"enabled":true,"options":[{"id":"oral","nameAr":"بالفم","nameEn":"Oral"}]}]}`
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, catalog); err != nil {
		t.Fatal(err)
	}
	payload := func(history any) string {
		return core.JSON(map[string]any{"patientId": "p", "visitId": "v", "mode": "administration", "history": history, "reason": "Correct clinical documentation"})
	}
	part := func(id any, version int, answers map[string]any) map[string]any {
		return map[string]any{"id": id, "version": version, "body": map[string]any{"answers": answers}}
	}
	code, out := h.call("staff", "POST", "vaccination-encounters", payload(part("", 0, map[string]any{"vaccineName": "Given", "route": "invalid"})), "invalid-route")
	if code != 400 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part("", 0, map[string]any{"vaccineName": "Given", "route": "oral"})), "configured-given")
	if code != 200 {
		t.Fatal(code, out)
	}
	original := out["data"].(map[string]any)["history"].(map[string]any)
	id := original["id"]
	h.savedRecord(id.(string))
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part(id, 1, map[string]any{"vaccineName": "Corrected", "route": "oral"})), "correct-given")
	if code != 200 {
		t.Fatal(code, out)
	}
	revised := out["data"].(map[string]any)["history"].(map[string]any)
	body := revised["body"].(map[string]any)
	if revised["sourceId"] != id || body["administeredAt"] != "2026-10-06T09:00:00Z" || body["administeredDate"] != "2026-10-06" {
		t.Fatal("correction changed administration provenance", revised)
	}
	var originalName, originalStatus string
	h.db.QueryRow(`SELECT json_extract(body,'$.vaccineName'),status FROM records WHERE id=?`, id).Scan(&originalName, &originalStatus)
	if originalName != "Given" || originalStatus != "superseded" {
		t.Fatal("original administration changed", originalName, originalStatus)
	}
}

func TestVaccinationEncounterRevisionsAndStoredPermissions(t *testing.T) {
	h := setup(t)
	catalog := `{"vaccinationHistoryFields":[{"id":"vaccineName","nameAr":"اسم التطعيم","nameEn":"Vaccine name","type":"text","required":true,"enabled":true}]}`
	h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, catalog)
	save := func(history, key string, status int) map[string]any {
		t.Helper()
		code, out := h.call("staff", "POST", "vaccination-encounters", `{"patientId":"p","visitId":"v","reason":"Clinical correction","history":`+history+`}`, key)
		if code != status {
			t.Fatalf("save %s: %d %v", key, code, out)
		}
		data, _ := out["data"].(map[string]any)
		return data
	}
	body := func(answers string) string {
		return `{"body":{"answers":` + answers + `,"vaccinationSettingsVersion":1}}`
	}
	given := save(body(`{"vaccineName":"Given"}`), "given", 200)
	history := given["history"].(map[string]any)
	if history["body"].(map[string]any)["vaccinationEncounterId"] == nil {
		t.Fatal("encounter identity missing", given)
	}
	// A duplicate command returns the original dose rather than registering another.
	if save(body(`{"vaccineName":"Given"}`), "given", 200)["history"].(map[string]any)["id"] != history["id"] {
		t.Fatal("replay created another dose")
	}
	revision := func(record map[string]any, answers string, version int) string {
		return `{"id":"` + record["id"].(string) + `","version":` + strconv.Itoa(version) + `,"body":{"answers":` + answers + `}}`
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.create"]' WHERE id='s'`)
	save(revision(history, `{"vaccineName":"Create-only correction"}`, 1), "create-only-revise", 403)
	h.db.Exec(`UPDATE users SET permissions='["clinical.write"]' WHERE id='s'`)
	save(body(`{"vaccineName":"Write-only new dose"}`), "write-only-create", 403)
	updated := save(revision(history, `{"vaccineName":"Given corrected"}`, 1), "revise", 200)["history"].(map[string]any)
	if updated["sourceId"] != history["id"] || updated["body"].(map[string]any)["vaccinationEncounterId"] != history["body"].(map[string]any)["vaccinationEncounterId"] {
		t.Fatal("revision provenance lost", updated)
	}
	save(revision(history, `{"vaccineName":"Stale"}`, 1), "stale", 409)
}
