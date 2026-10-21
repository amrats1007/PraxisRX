package auth

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

const growthDefaults = `{"defaultReference":"who","defaultMetric":"weight","references":[]}`
const growthCustom = `{"defaultReference":"custom-reference","defaultMetric":"weight","references":[{"id":"custom-reference","nameAr":"مرجع تجريبي","nameEn":"Synthetic reference","source":"Synthetic test data","edition":"1","enabled":true,"tables":[{"id":"table-male","metric":"weight","sex":"male","posture":"","rows":[{"id":"row-birth","age":0,"p3":2,"p10":3,"p50":4,"p90":5,"p97":6},{"id":"row-year","age":12,"p3":4,"p10":5,"p50":6,"p90":7,"p97":8},{"id":"row-two-years","age":24,"p3":6,"p10":7,"p50":8,"p90":9,"p97":10}]}]}]}`

func TestGrowthStandardsSettingAcceptsValidatedDefaultsAndCustomReferences(t *testing.T) {
	for _, raw := range []string{growthDefaults, growthCustom} {
		if !validateSetting("growthStandards", json.RawMessage(raw)) {
			t.Fatalf("valid growth standards rejected: %s", raw)
		}
	}
}

func TestGrowthStandardsReadProjectionDefaultsPermissionsAndCorruption(t *testing.T) {
	f := fixture(t)
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('security','{"secret":"private"}',1,'now')`); err != nil {
		t.Fatal(err)
	}
	for i, grant := range []string{"clinical.read", "clinical.write", "clinical.create", "settings.read", "settings.create", "settings.manage", "settings.delete"} {
		a := f.actor(fmt.Sprintf("reader-%d", i), "staff", []string{grant})
		response := f.request(a, "GET", "/api/v1/staff/growth-standards", "", "")
		wantStatus(t, response, 200)
		got := data(t, response)
		value, ok := got["value"].(map[string]any)
		if !ok || got["version"] != float64(0) || value["defaultReference"] != "who" || value["defaultMetric"] != "weight" || len(value["references"].([]any)) != 0 || len(got) != 2 {
			t.Fatalf("unexpected default projection: %s", response.Body.String())
		}
		if strings.Contains(response.Body.String(), "private") || strings.Contains(response.Body.String(), "security") {
			t.Fatal("unrelated settings leaked")
		}
	}
	var count int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM settings WHERE key IN ('growthStandards','vitals')`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("reading defaults wrote settings: count=%d error=%v", count, err)
	}
	unrelated := f.actor("unrelated", "staff", []string{"patients.read"})
	guardian := f.actor("guardian", "guardian", nil)
	wantStatus(t, f.request(unrelated, "GET", "/api/v1/staff/growth-standards", "", ""), 403)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/staff/growth-standards", "", ""), 401)
	wantStatus(t, f.request(authClient{}, "GET", "/api/v1/staff/growth-standards", "", ""), 401)
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('growthStandards','{"defaultReference":"invalid"}',4,'now')`); err != nil {
		t.Fatal(err)
	}
	reader := f.actor("corruption-reader", "staff", []string{"clinical.read"})
	response := f.request(reader, "GET", "/api/v1/staff/growth-standards", "", "")
	wantStatus(t, response, 409)
	if !strings.Contains(response.Body.String(), "invalid_configuration") {
		t.Fatal(response.Body.String())
	}
}

func TestGrowthStandardsRoundTripVersionReplayAndClinicalWriteDenied(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	clinical := f.actor("clinical", "staff", []string{"clinical.read", "clinical.write", "clinical.create"})
	wantStatus(t, f.request(clinical, "GET", "/api/v1/staff/settings", "", ""), 403)
	body := `{"version":0,"value":` + growthCustom + `}`
	wantStatus(t, f.request(clinical, "PUT", "/api/v1/staff/settings/growthStandards", "clinical-write", body), 403)
	created := f.request(admin, "PUT", "/api/v1/staff/settings/growthStandards", "create", body)
	wantStatus(t, created, 200)
	if data(t, created)["version"] != float64(1) {
		t.Fatal(created.Body.String())
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/growthStandards", "create", body), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/growthStandards", "stale", body), 409)
	read := f.request(clinical, "GET", "/api/v1/staff/growth-standards", "", "")
	wantStatus(t, read, 200)
	value := data(t, read)
	if value["version"] != float64(1) || value["value"].(map[string]any)["defaultReference"] != "custom-reference" {
		t.Fatal(read.Body.String())
	}
	invalid := strings.Replace(growthCustom, `"age":0`, `"age":-1`, 1)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/growthStandards", "invalid", `{"version":1,"value":`+invalid+`}`), 400)
	var version, audits int
	if err := f.db.QueryRow(`SELECT version FROM settings WHERE key='growthStandards'`).Scan(&version); err != nil || version != 1 {
		t.Fatalf("invalid or stale request changed version: %d %v", version, err)
	}
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM audit WHERE action='settings.update' AND resource='growthStandards'`).Scan(&audits); err != nil || audits != 1 {
		t.Fatalf("expected one audited mutation: %d %v", audits, err)
	}
}

func TestGrowthStandardsIndependentCreateEditDeleteAtEveryCollectionLevel(t *testing.T) {
	for _, level := range []string{"reference", "table", "row"} {
		for _, operation := range []string{"create", "edit", "delete"} {
			t.Run(level+"/"+operation, func(t *testing.T) {
				f := fixture(t)
				var before map[string]any
				json.Unmarshal([]byte(growthCustom), &before)
				before["defaultReference"] = "who"
				refs := before["references"].([]any)
				second := cloneGrowthObject(t, refs[0].(map[string]any))
				prefixGrowthIDs(second, "second-")
				second["id"] = "custom-second"
				before["references"] = append(refs, second)
				tables := refs[0].(map[string]any)["tables"].([]any)
				female := cloneGrowthObject(t, tables[0].(map[string]any))
				prefixGrowthIDs(female, "female-")
				female["id"], female["sex"] = "table-female", "female"
				refs[0].(map[string]any)["tables"] = append(tables, female)
				if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('growthStandards',?,1,'now')`, core.JSON(before)); err != nil {
					t.Fatal(err)
				}
				next := cloneGrowthObject(t, before)
				growthMutation(next, level, operation)
				body := core.JSON(map[string]any{"version": 1, "value": next})
				for _, grant := range []string{"settings.create", "settings.manage", "settings.delete"} {
					if grant == map[string]string{"create": "settings.create", "edit": "settings.manage", "delete": "settings.delete"}[operation] {
						continue
					}
					a := f.actor(grant, "staff", []string{grant})
					wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/growthStandards", grant, body), 403)
				}
				grant := map[string]string{"create": "settings.create", "edit": "settings.manage", "delete": "settings.delete"}[operation]
				allowed := f.actor("allowed", "staff", []string{grant})
				result := f.request(allowed, "PUT", "/api/v1/staff/settings/growthStandards", "allowed", body)
				wantStatus(t, result, 200)
				if data(t, result)["version"] != float64(2) {
					t.Fatal(result.Body.String())
				}
			})
		}
	}
}

func cloneGrowthObject(t *testing.T, value map[string]any) map[string]any {
	t.Helper()
	var cloned map[string]any
	if err := json.Unmarshal([]byte(core.JSON(value)), &cloned); err != nil {
		t.Fatal(err)
	}
	return cloned
}

func growthMutation(value map[string]any, level, operation string) {
	owner, property := value, "references"
	if level != "reference" {
		owner = owner[property].([]any)[0].(map[string]any)
		property = "tables"
	}
	if level == "row" {
		owner = owner[property].([]any)[0].(map[string]any)
		property = "rows"
	}
	items := owner[property].([]any)
	switch operation {
	case "delete":
		owner[property] = items[:len(items)-1]
	case "edit":
		field, changed := "nameEn", any("Edited reference")
		if level == "table" {
			field, changed = "metric", "bmi"
		} else if level == "row" {
			field, changed = "p50", float64(4.5)
		}
		items[0].(map[string]any)[field] = changed
	case "create":
		var item map[string]any
		json.Unmarshal([]byte(core.JSON(items[0])), &item)
		prefixGrowthIDs(item, "added-")
		item["id"] = "custom-added"
		if level == "table" {
			item["metric"] = "bmi"
		} else if level == "row" {
			item["age"] = float64(36)
		}
		owner[property] = append(items, item)
	}
}

func prefixGrowthIDs(value map[string]any, prefix string) {
	if id, ok := value["id"].(string); ok {
		value["id"] = prefix + id
	}
	for _, field := range []string{"tables", "rows"} {
		for _, child := range growthList(value[field]) {
			prefixGrowthIDs(child.(map[string]any), prefix)
		}
	}
}

func growthList(value any) []any {
	list, _ := value.([]any)
	return list
}

func TestGrowthStandardsClosureFreezesConfigurationWritesButAllowsRead(t *testing.T) {
	f := fixture(t)
	a := f.actor("admin", "staff", []string{"settings.create", "settings.manage", "settings.delete", "applications.growth-standards.open"})
	body := `{"version":0,"value":` + growthDefaults + `}`
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/growthStandards", "saved", body), 200)
	wantStatus(t, f.request(a, "POST", "/api/v1/staff/application-access/growth-standards/close", "closed", `{"version":0}`), 200)
	wantStatus(t, f.request(a, "GET", "/api/v1/staff/growth-standards", "", ""), 200)
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/growthStandards", "saved", body), 423)
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/growthStandards", "closed-edit", `{"version":1,"value":`+strings.Replace(growthDefaults, "weight", "height", 1)+`}`), 423)
	wantStatus(t, f.request(a, "POST", "/api/v1/staff/application-access/growth-standards/open", "opened", `{"version":1}`), 200)
	wantStatus(t, f.request(a, "PUT", "/api/v1/staff/settings/growthStandards", "open-edit", `{"version":1,"value":`+strings.Replace(growthDefaults, "weight", "height", 1)+`}`), 200)
}

func TestGrowthStandardsSaveCanonicalizesOptionalMetadataForSettingsReaders(t *testing.T) {
	f := fixture(t)
	a := f.actor("creator", "staff", []string{"settings.create"})
	response := f.request(a, "PUT", "/api/v1/staff/settings/growthStandards", "create-sparse", `{"version":0,"value":`+sparseGrowthCustom()+`}`)
	wantStatus(t, response, 200)
	assertCanonicalGrowthStrings(t, data(t, response)["value"].(map[string]any))
	settings := f.request(a, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settings, 200)
	assertCanonicalGrowthStrings(t, data(t, settings)["growthStandards"].(map[string]any))
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='growthStandards'`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(raw), &stored); err != nil {
		t.Fatal(err)
	}
	assertCanonicalGrowthStrings(t, stored)
}

func TestGrowthStandardsCreateOnlyAdditionPreservesSparseHistoricalReference(t *testing.T) {
	f := fixture(t)
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('growthStandards',?,1,'now')`, sparseGrowthCustom()); err != nil {
		t.Fatal(err)
	}
	creator := f.actor("creator", "staff", []string{"settings.create"})
	var next map[string]any
	if err := json.Unmarshal([]byte(sparseGrowthCustom()), &next); err != nil {
		t.Fatal(err)
	}
	refs := next["references"].([]any)
	existing := refs[0].(map[string]any)
	existing["nameAr"], existing["source"], existing["edition"] = "", "", ""
	existing["tables"].([]any)[0].(map[string]any)["posture"] = ""
	added := cloneGrowthObject(t, existing)
	prefixGrowthIDs(added, "added-")
	added["id"], added["nameEn"] = "custom-added", "New synthetic reference"
	next["references"] = append(refs, added)
	response := f.request(creator, "PUT", "/api/v1/staff/settings/growthStandards", "add-only", core.JSON(map[string]any{"version": 1, "value": next}))
	wantStatus(t, response, 200)
	got := data(t, response)
	if got["version"] != float64(2) || len(got["value"].(map[string]any)["references"].([]any)) != 2 {
		t.Fatal(response.Body.String())
	}
	assertCanonicalGrowthStrings(t, got["value"].(map[string]any))
}

func TestGrowthStandardsRefusesOverwritingMalformedStoredConfiguration(t *testing.T) {
	f := fixture(t)
	const malformed = `{"defaultReference":"who"}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('growthStandards',?,1,'now')`, malformed); err != nil {
		t.Fatal(err)
	}
	admin := f.actor("admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	response := f.request(admin, "PUT", "/api/v1/staff/settings/growthStandards", "cannot-overwrite-invalid", `{"version":1,"value":`+growthDefaults+`}`)
	wantStatus(t, response, 409)
	if !strings.Contains(response.Body.String(), "invalid_configuration") {
		t.Fatal(response.Body.String())
	}
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='growthStandards'`).Scan(&raw, &version); err != nil || raw != malformed || version != 1 {
		t.Fatalf("malformed stored configuration overwritten: %s version=%d error=%v", raw, version, err)
	}
}

func TestGrowthStandardsSparseHistoricalNoOpStaysReadOnlyWhenClosed(t *testing.T) {
	f := fixture(t)
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('growthStandards',?,1,'now')`, sparseGrowthCustom()); err != nil {
		t.Fatal(err)
	}
	editor := f.actor("editor", "staff", []string{"settings.manage"})
	wantStatus(t, f.request(editor, "POST", "/api/v1/staff/application-access/growth-standards/close", "closed", `{"version":0}`), 200)
	read := f.request(editor, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	value := data(t, read)["growthStandards"].(map[string]any)
	assertCanonicalGrowthStrings(t, value)
	noOp := f.request(editor, "PUT", "/api/v1/staff/settings/growthStandards", "unchanged-sparse", core.JSON(map[string]any{"version": 1, "value": value}))
	wantStatus(t, noOp, 200)
	if data(t, noOp)["version"] != float64(1) {
		t.Fatal(noOp.Body.String())
	}
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='growthStandards'`).Scan(&raw, &version); err != nil || raw != sparseGrowthCustom() || version != 1 {
		t.Fatalf("read/no-op rewrote a closed setting: %s version=%d error=%v", raw, version, err)
	}
}

func sparseGrowthCustom() string {
	return strings.NewReplacer(`"nameAr":"مرجع تجريبي",`, "", `"source":"Synthetic test data",`, "", `"edition":"1",`, "", `"posture":"",`, "").Replace(growthCustom)
}

func assertCanonicalGrowthStrings(t *testing.T, value map[string]any) {
	t.Helper()
	reference := value["references"].([]any)[0].(map[string]any)
	for _, field := range []string{"nameAr", "source", "edition"} {
		if got, ok := reference[field].(string); !ok || got != "" {
			t.Fatalf("missing canonical empty %s: %+v", field, reference)
		}
	}
	if got, ok := reference["nameEn"].(string); !ok || got != "Synthetic reference" {
		t.Fatalf("existing reference name changed: %+v", reference)
	}
	table := reference["tables"].([]any)[0].(map[string]any)
	if got, ok := table["posture"].(string); !ok || got != "" {
		t.Fatalf("missing canonical empty posture: %+v", table)
	}
}
