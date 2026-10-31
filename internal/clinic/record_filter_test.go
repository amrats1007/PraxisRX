package clinic

import "testing"

func TestVaccinationRecordsFilterKindAndStatusBeforePagination(t *testing.T) {
	h := setup(t)
	for _, item := range []struct{ id, kind, status, at string }{
		{"older-vaccine", "vaccination_history", "saved", "2025-01-01T08:00:00Z"},
		{"new-note", "note", "saved", "2026-10-06T08:00:00Z"},
		{"removed-plan", "vaccination_recommendation", "superseded", "2026-10-06T09:00:00Z"},
	} {
		if _, err := h.db.Exec("INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES(?,'p',?,'{}',?,'s',?)", item.id, item.kind, item.status, item.at); err != nil {
			t.Fatal(err)
		}
	}
	code, out, _ := pageCall(h, "staff", "records?patientId=p&kind=vaccination_history,vaccination_recommendation&status=saved&limit=1")
	if code != 200 {
		t.Fatal(code, out)
	}
	items := out["data"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["id"] != "older-vaccine" {
		t.Fatal("vaccination summary must not be hidden by newer notes or removed recommendations", out)
	}
}

func TestVaccinationRecordReadProjectsProductNameWithoutChangingBody(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec("INSERT INTO stock_products(id,name,unit,units_per_container,low_stock,open_hours,created_at) VALUES('product','MMR','dose',1,0,0,'2026-10-17T08:00:00Z')"); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('dose','p','vaccination','{"productId":"product","administeredAt":"2026-10-17T08:00:00Z"}','saved','s','2026-10-17T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, out, _ := pageCall(h, "staff", "records?patientId=p&kind=vaccination&status=saved")
	if code != 200 {
		t.Fatal(code, out)
	}
	items := out["data"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["productName"] != "MMR" {
		t.Fatal(out)
	}
	var body string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id='dose'").Scan(&body); err != nil {
		t.Fatal(err)
	}
	if body != `{"productId":"product","administeredAt":"2026-10-17T08:00:00Z"}` {
		t.Fatal("read mutated clinical record", body)
	}
	code, out = h.call("staff", "GET", "reports?from=2026-10-17&to=2026-10-17", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	vaccinations := out["data"].(map[string]any)["vaccinations"].(map[string]any)
	byProduct := vaccinations["byProduct"].([]any)
	if len(byProduct) != 1 || byProduct[0].(map[string]any)["vaccineName"] != "MMR" || byProduct[0].(map[string]any)["legacyUnit"] != "dose" {
		t.Fatal("archived vaccination labels lost from report", vaccinations)
	}
}
