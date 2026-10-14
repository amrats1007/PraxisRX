package clinic

import (
	"testing"
)

func TestStaffAliasHistoryResolvesEntireCanonicalFamilyButGuardianStaysOriginal(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Old duplicate','p','2026-10-06T08:00:00Z')`, `INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('root-record','p','note','{"text":"Root record"}','signed','s','2026-10-06T09:00:00Z','s','2026-10-06T09:00:00Z'),('alias-record','alias','note','{"text":"Original alias record"}','signed','s','2026-10-06T09:00:00Z','s','2026-10-06T09:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "GET", "records?patientId=alias&limit=25", "", "")
	if code != 200 || len(out["data"].([]any)) != 2 {
		t.Fatal(code, out)
	}
	seen := map[string]string{}
	for _, row := range out["data"].([]any) {
		r := row.(map[string]any)
		seen[r["id"].(string)] = r["patientId"].(string)
	}
	if seen["root-record"] != "p" || seen["alias-record"] != "alias" {
		t.Fatal("original anchors changed", seen)
	}
	code, out = h.call("guardian", "GET", "records?patientId=p&limit=25", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] != "root-record" {
		t.Fatal("guardian expanded to alias", code, out)
	}
}

func TestStaffAliasTaskAndFinancialHistoryUsesGroupingRootOnlyForReads(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Duplicate','p','2026-10-06T08:00:00Z')`, `INSERT INTO tasks(id,patient_id,title,kind,body,created_at) VALUES('root-task','p','Root call','call','{}','2026-10-06T08:00:00Z'),('alias-task','alias','Alias call','call','{}','2026-10-06T08:00:00Z')`, `INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('root-payment','p','cash',1000,'s','2026-10-06T08:00:00Z'),('alias-payment','alias','cash',2000,'s','2026-10-06T08:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, resource := range []string{"tasks", "payments"} {
		code, out := h.call("staff", "GET", resource+"?patientId=alias&limit=25", "", "")
		if code != 200 || len(out["data"].([]any)) != 2 {
			t.Errorf("%s %d %v", resource, code, out)
		} else {
			seen := map[string]bool{}
			for _, row := range out["data"].([]any) {
				seen[row.(map[string]any)["patientId"].(string)] = true
			}
			if !seen["p"] || !seen["alias"] {
				t.Errorf("%s original identities %v", resource, seen)
			}
		}
	}
	code, out := h.call("staff", "GET", "financial-summary?patientId=alias", "", "")
	if code != 200 || out["data"].(map[string]any)["receiptsMinor"] != float64(3000) {
		t.Error("combined balance", code, out)
	}
	code, out = h.call("guardian", "GET", "payments?patientId=p&limit=25", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["patientId"] != "p" {
		t.Fatal("guardian financial expansion", code, out)
	}
}
