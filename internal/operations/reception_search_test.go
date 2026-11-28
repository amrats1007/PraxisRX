package operations

import (
	"net/url"
	"testing"
)

func TestGuardianDirectoryFiltersStatusBeforePaging(t *testing.T) {
	h := setup(t)
	_, err := h.db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,active,created_at)
		VALUES('g-off','guardian','g-off','Guardian Inactive','x',0,'2026-10-07'),
		      ('g-on','guardian','g-on','Guardian Active','x',1,'2026-10-08'),
		      ('staff-off','staff','staff-off','Guardian Staff','x',0,'2026-10-09')`)
	if err != nil {
		t.Fatal(err)
	}
	for path, id := range map[string]string{
		"guardians?search=Guardian&limit=1":                        "g-on",
		"guardians?search=Guardian&limit=1&status=inactive":        "g-off",
		"guardians?search=Guardian&limit=1&status=active&offset=1": "g",
		"guardians?search=Inactive&status=active":                  "",
	} {
		code, out := h.call("staff", "GET", path, "", "")
		if code != 200 {
			t.Fatal(path, code, out)
		}
		rows := out["data"].([]any)
		if id == "" && len(rows) == 0 {
			continue
		}
		if id == "" || len(rows) != 1 || rows[0].(map[string]any)["id"] != id {
			t.Fatalf("%s: expected %q, got %v", path, id, out)
		}
	}
}

func TestPatientSearchNormalizesArabicDigitsAndName(t *testing.T) {
	h := setup(t)
	created := h.post("patients", `{"name":"أَحْمَد","dob":"2024-01-01","gender":"male","phone":"01234567890","address":"الإسكندرية","contacts":[{"name":"خَال","relationship":"uncle","phone":"01012345678"}]}`, "arabic", 200)
	id := created["data"].(map[string]any)["id"].(string)
	for _, term := range []string{"احمد", "الاسكندرية", "٠١٢٣٤٥٦٧٨٩٠", "خال", "01012345678", id} {
		code, out := h.call("staff", "GET", "patients?limit=1&offset=0&search="+url.QueryEscape(term), "", "")
		if code != 200 {
			t.Fatal(code, out)
		}
		data := out["data"].([]any)
		if len(data) != 1 || data[0].(map[string]any)["id"] != id {
			t.Fatalf("%q not found: %v", term, out)
		}
	}
	code, out := h.call("staff", "GET", "patients?limit=1&offset=1&search="+url.QueryEscape("احمد"), "", "")
	if code != 200 || len(out["data"].([]any)) != 0 {
		t.Fatal(code, out)
	}
	h.post("patients", `{"name":"Alias","dob":"2024-02-01","gender":"male","phone":"01222222222"}`, "source", 200)
	var source string
	if err := h.db.QueryRow(`SELECT id FROM patients WHERE name='Alias'`).Scan(&source); err != nil {
		t.Fatal(err)
	}
	h.post("patients/"+source+"/merge", `{"targetId":"`+id+`","version":1,"reason":"verified","bindingResolutions":[]}`, "merge", 200)
	_, out = h.call("staff", "GET", "patients?search="+url.QueryEscape(source), "", "")
	if len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != id {
		t.Fatal("source ID alias lost", out)
	}
	code, out = h.call("guardian", "GET", "children?search="+url.QueryEscape("احمد"), "", "")
	if code != 200 || len(out["data"].(map[string]any)["patients"].([]any)) != 1 {
		t.Fatal("guardian binding changed", code, out)
	}
}
func TestPatientSearchTreatsWildcardLiterally(t *testing.T) {
	h := setup(t)
	h.post("patients", `{"name":"50%_child","dob":"2024-01-01","gender":"male","phone":"01234567890"}`, "wildcard", 200)
	for _, term := range []string{"%", "_"} {
		code, out := h.call("staff", "GET", "patients?search="+url.QueryEscape(term), "", "")
		if code != 200 || len(out["data"].([]any)) != 1 {
			t.Fatal("wildcard widened search", term, code, out)
		}
	}
}

func TestPatientSearchUpdatesFollowIdentityTransactions(t *testing.T) {
	h := setup(t)
	created := h.post("patients", `{"name":"Original","dob":"2024-01-01","gender":"male","phone":"01234567890","address":"Before"}`, "create-update-search", 200)
	id := created["data"].(map[string]any)["id"].(string)
	code, out := h.call("staff", "PUT", "patients/"+id, `{"version":1,"name":"إبراهيم","dob":"2024-01-01","gender":"male","phone":"01234567890","address":"Changed","reason":"verified"}`, "update-search")
	if code != 200 {
		t.Fatal(code, out)
	}
	for _, tc := range []struct {
		term  string
		count int
	}{{"ابراهيم", 1}, {"Changed", 1}, {"Original", 0}, {"Before", 0}} {
		code, out = h.call("staff", "GET", "patients?search="+url.QueryEscape(tc.term), "", "")
		if code != 200 || len(out["data"].([]any)) != tc.count {
			t.Fatal(tc, code, out)
		}
	}
	code, out = h.call("guardian", "PUT", "children/p/demographics", `{"version":1,"phone":"01234567890","address":"الْجِيزَة"}`, "guardian-address")
	if code != 200 {
		t.Fatal(code, out)
	}
	code, out = h.call("staff", "GET", "patients?search="+url.QueryEscape("الجيزة"), "", "")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "p" {
		t.Fatal("guardian update left stale search", code, out)
	}
}
