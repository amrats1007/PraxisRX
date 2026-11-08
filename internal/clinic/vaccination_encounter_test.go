package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"strconv"
	"testing"
	"time"
)

func TestVisitVaccinationAdministrationIsDistinctFromHistoricalDocumentation(t *testing.T) {
	h := setup(t)
	request := `{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"answers":{"vaccineName":"Given during visit","administeredDate":"2026-10-06","doseAmount":0.5,"doseUnit":"ml"}}},"next":{"body":{"answers":{"vaccineName":"Optional next dose"}}}}`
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
	if data["next"] == nil {
		t.Fatal("optional next dose was lost")
	}
	code, replay := h.call("staff", "POST", "vaccination-encounters", request, "visit-dose")
	if code != 200 || replay["data"].(map[string]any)["history"].(map[string]any)["id"] != given["id"] {
		t.Fatal("duplicate dose created", code, replay)
	}
	for _, input := range []string{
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
	payload := func(history, next any) string {
		return core.JSON(map[string]any{"patientId": "p", "visitId": "v", "mode": "administration", "history": history, "next": next, "reason": "Correct clinical documentation"})
	}
	part := func(id any, version int, answers map[string]any) map[string]any {
		return map[string]any{"id": id, "version": version, "body": map[string]any{"answers": answers}}
	}
	code, out := h.call("staff", "POST", "vaccination-encounters", payload(part("", 0, map[string]any{"vaccineName": "Given", "route": "invalid"}), nil), "invalid-route")
	if code != 400 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part("", 0, map[string]any{"vaccineName": "Given", "route": "oral"}), nil), "configured-given")
	if code != 200 {
		t.Fatal(code, out)
	}
	original := out["data"].(map[string]any)["history"].(map[string]any)
	id := original["id"]
	h.savedRecord(id.(string))
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part(id, 1, map[string]any{"vaccineName": "Corrected", "route": "oral"}), nil), "correct-given")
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
	var before, after int
	h.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&before)
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part("", 0, map[string]any{"vaccineName": "Must roll back", "route": "oral"}), part("", 0, map[string]any{"targetDate": "not-a-date"})), "invalid-next")
	if code != 400 {
		t.Fatal(code, out)
	}
	h.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&after)
	if before != after {
		t.Fatal("invalid next dose partially saved an administration")
	}
}

func TestCombinedVaccinationOptionalNextAndAtomicRevisions(t *testing.T) {
	h := setup(t)
	catalog := `{"vaccinationHistoryFields":[{"id":"vaccineName","nameAr":"اسم التطعيم","nameEn":"Vaccine name","type":"text","required":true,"enabled":true}],"vaccinationRecommendationFields":[{"id":"vaccineName","nameAr":"اسم التطعيم","nameEn":"Vaccine name","type":"text","required":true,"enabled":true},{"id":"targetDate","nameAr":"الموعد","nameEn":"Due date","type":"date","required":true,"enabled":true}]}`
	h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, catalog)
	save := func(history, next, key string, status int) map[string]any {
		t.Helper()
		code, out := h.call("staff", "POST", "vaccination-encounters", `{"patientId":"p","visitId":"v","reason":"Clinical correction","history":`+history+`,"next":`+next+`}`, key)
		if code != status {
			t.Fatalf("save %s: %d %v", key, code, out)
		}
		data, _ := out["data"].(map[string]any)
		return data
	}
	body := func(answers string) string {
		return `{"body":{"answers":` + answers + `,"vaccinationSettingsVersion":1}}`
	}
	only := save(body(`{"vaccineName":"Given only"}`), "null", "only", 200)
	if only["next"] != nil {
		t.Fatal("empty optional section created a recommendation", only)
	}
	both := save(body(`{"vaccineName":"Given"}`), body(`{"vaccineName":"Next without a date"}`), "both", 200)
	history, next := both["history"].(map[string]any), both["next"].(map[string]any)
	hb, nb := history["body"].(map[string]any), next["body"].(map[string]any)
	if hb["vaccinationEncounterId"] == nil || hb["vaccinationEncounterId"] != nb["vaccinationEncounterId"] {
		t.Fatal("records are not linked", both)
	}
	for _, field := range nb["fields"].([]any) {
		if field.(map[string]any)["required"] == true {
			t.Fatal("next vaccination field remained required")
		}
	}
	var before int
	h.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&before)
	save(body(`{"vaccineName":"Must roll back"}`), body(`{"targetDate":"invalid-date"}`), "invalid-next", 400)
	var after int
	h.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&after)
	if before != after {
		t.Fatal("part of an invalid combined vaccination was saved")
	}
	// A duplicate command returns the original pair rather than registering another dose.
	replay := save(body(`{"vaccineName":"Given"}`), body(`{"vaccineName":"Next without a date"}`), "both", 200)
	if replay["history"].(map[string]any)["id"] != history["id"] {
		t.Fatal("replay created another dose")
	}
	revision := func(record map[string]any, answers string, version int) string {
		return `{"id":"` + record["id"].(string) + `","version":` + strconv.Itoa(version) + `,"body":{"answers":` + answers + `}}`
	}
	updated := save(revision(history, `{"vaccineName":"Given corrected"}`, 1), revision(next, `{"targetDate":"2026-11-01"}`, 1), "revise", 200)
	if updated["history"].(map[string]any)["sourceId"] != history["id"] || updated["next"].(map[string]any)["sourceId"] != next["id"] {
		t.Fatal("revision provenance lost", updated)
	}
	save(revision(history, `{"vaccineName":"Stale"}`, 1), "null", "stale", 409)
	var movements int
	h.db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name='stock_movements'`).Scan(&movements)
	if movements != 0 {
		t.Fatal("documentation altered stock")
	}
}

func TestCombinedVaccinationAtomicSaveLinkageAndStoredPermissions(t *testing.T) {
	h := setup(t)
	create := func(key string) map[string]any {
		t.Helper()
		code, out := h.call("staff", "POST", "vaccination-encounters", `{"patientId":"p","visitId":"v","history":{"body":{"answers":{"vaccineName":"Given","administeredDate":"2026-10-05"}}},"next":{"body":{"answers":{"vaccineName":"Next"}}}}`, key)
		if code != 200 {
			t.Fatal(code, out)
		}
		return out["data"].(map[string]any)
	}
	first, other := create("first"), create("other")
	part := func(record any, version int, answers string) map[string]any {
		return map[string]any{"id": record.(map[string]any)["id"], "version": version, "body": core.DecodeJSON([]byte(`{"answers":` + answers + `}`))}
	}
	payload := func(history, next any) string {
		return core.JSON(map[string]any{"patientId": "p", "visitId": "v", "history": history, "next": next, "reason": "Reviewed clinical correction"})
	}
	code, out := h.call("staff", "POST", "vaccination-encounters", payload(part(first["history"], 1, `{"vaccineName":"Corrected"}`), part(other["next"], 1, `{"vaccineName":"Wrong pair"}`)), "wrong-pair")
	if code != 409 {
		t.Fatal("mixed independent vaccinations", code, out)
	}
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part(first["history"], 1, `{"vaccineName":"Corrected","administeredDate":"2026-10-05"}`), part(first["next"], 99, `{"vaccineName":"Next"}`)), "stale-save")
	if code != 409 {
		t.Fatal("stale next version was saved", code, out)
	}
	var status string
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, first["history"].(map[string]any)["id"]).Scan(&status)
	if status != "saved" {
		t.Fatal("history changed before next vaccination failed")
	}
	h.savedRecord(first["history"].(map[string]any)["id"].(string))
	h.savedRecord(first["next"].(map[string]any)["id"].(string))
	var original string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, first["history"].(map[string]any)["id"]).Scan(&original)
	h.db.Exec(`UPDATE users SET permissions='["clinical.write"]' WHERE id='s'`)
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part(first["history"], 1, `{"vaccineName":"Changed","administeredDate":"2026-10-05"}`), part(first["next"], 1, `{"vaccineName":"  "}`)), "forbidden-remove")
	if code != 403 {
		t.Fatal("removing an upcoming vaccination bypassed delete permission", code, out)
	}
	h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`)
	code, out = h.call("staff", "POST", "vaccination-encounters", payload(part(first["history"], 1, `{"vaccineName":"Changed","administeredDate":"2026-10-05"}`), part(first["next"], 1, `{}`)), "remove-next")
	if code != 200 || out["data"].(map[string]any)["next"] != nil {
		t.Fatal("could not clear optional upcoming data", code, out)
	}
	var unchanged string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, first["history"].(map[string]any)["id"]).Scan(&unchanged)
	if original != unchanged {
		t.Fatal("saved history body was changed")
	}
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, first["next"].(map[string]any)["id"]).Scan(&status)
	if status != "superseded" {
		t.Fatal("cleared recommendation is still active")
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.write"]' WHERE id='s'`)
	code, out = h.call("staff", "POST", "vaccination-encounters", `{"patientId":"p","visitId":"v","history":{"body":{"answers":{"vaccineName":"New","administeredDate":"2026-10-05"}}}}`, "create-with-write")
	if code != 403 {
		t.Fatal("write-only user created a new vaccination", code, out)
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.create"]' WHERE id='s'`)
	create("create-only")
}
