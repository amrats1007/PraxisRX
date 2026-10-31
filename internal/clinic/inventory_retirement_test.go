package clinic

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRetiredInventoryEndpointsAreUnavailable(t *testing.T) {
	h := setup(t)
	for _, route := range []struct{ method, path string }{
		{"GET", "stock"}, {"GET", "stock/movements"}, {"GET", "vaccine-options"},
		{"POST", "stock/products"}, {"POST", "stock/receive"},
		{"POST", "stock/containers/old/open"}, {"POST", "stock/containers/old/waste"},
		{"POST", "stock/containers/old/adjust"}, {"POST", "stock/containers/old/quarantine"},
		{"POST", "stock/containers/old/release"}, {"POST", "stock/lots/old/quarantine"},
		{"POST", "stock/lots/old/release"}, {"POST", "stock/discrepancies/old/resolve"},
		{"POST", "vaccinations"},
	} {
		t.Run(route.method+" "+route.path, func(t *testing.T) {
			code, out := h.call("staff", route.method, route.path, `{}`, "retired")
			if code != 404 {
				t.Fatalf("retired route returned %d: %v", code, out)
			}
		})
	}
	var count int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM commands").Scan(&count); err != nil || count != 0 {
		t.Fatal("retired routes created command records", count, err)
	}
}

func TestReportsRetainVaccinationsWithoutInventoryBusiness(t *testing.T) {
	h := scheduledConfirmation(t)
	createScheduledConfirmation(t, h, confirmationBody("Actual brand", "LOT-1"), "confirm")
	code, out := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	for _, key := range []string{"inventory", "stockAlerts", "nearExpiryDays", "stockMovements", "stockFlow", "discrepancies"} {
		if _, exists := data[key]; exists {
			t.Errorf("retired inventory report still contains %s", key)
		}
	}
	vaccinations := data["vaccinations"].(map[string]any)
	if vaccinations["clinicAdministrations"] != float64(1) {
		t.Fatal("schedule confirmation lost from vaccination reporting", vaccinations)
	}
	row := vaccinations["byProduct"].([]any)[0].(map[string]any)
	if row["vaccineName"] != "تطعيم تجريبي" || row["vaccineType"] != "Actual brand" {
		t.Fatal("vaccination report lost clinical details", row)
	}
}

func TestNewVaccinationDocumentationRejectsRetiredInventoryReferences(t *testing.T) {
	h := setup(t)
	code, out := h.call("staff", "POST", "vaccination-history", `{"patientId":"p","vaccineName":"Reported vaccine","administeredDate":"2024-10-06","doseStatus":"unknown","source":"document","evidenceNote":"Reviewed card","productId":"retired-product"}`, "retired-product")
	if code != 400 {
		t.Fatal("new clinical documentation accepted a retired inventory reference", code, out)
	}
	if out["error"].(map[string]any)["code"] != "invalid_input" {
		t.Fatal("new clinical documentation consulted the retired product catalog", out)
	}
}

func TestLegacyVaccinationCorrectionCannotAddInventoryProvenance(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('legacy','p','v','vaccination','{"doseAmount":0.5,"doseUnit":"ml","site":"arm"}','saved','s','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	h.expectUpdate("records/legacy", `{"version":1,"reason":"Correct note","body":{"doseAmount":0.5,"doseUnit":"ml","productId":"invented","notes":"Updated"}}`, "forged-product", 409)
}

func vaccinationRetirementRevisionFixture(t *testing.T, kind string) (*harness, string, map[string]any) {
	t.Helper()
	h := setup(t)
	var id string
	switch kind {
	case "vaccination_history":
		id = h.create("vaccination-history", `{"patientId":"p","vaccineName":"Reported","administeredDate":"2024-10-06","doseStatus":"known","doseAmount":0.5,"doseUnit":"ml","source":"document","evidenceNote":"Reviewed card","lotNumber":"OLD"}`, "history")
	case "vaccination_recommendation":
		id = h.create("vaccination-recommendations", `{"patientId":"p","vaccineName":"Next","doseAmount":0.5,"doseUnit":"ml","targetDate":"2026-10-07","instructions":"Clinical plan","lotNumber":"OLD"}`, "recommendation")
	case "vaccination_administration":
		out := h.expect("staff", "vaccination-encounters", `{"patientId":"p","visitId":"v","mode":"administration","history":{"body":{"answers":{"vaccineName":"Given","administeredDate":"2026-10-06","doseAmount":0.5,"doseUnit":"ml","lotNumber":"OLD"}}}}`, "administration", 200)
		id = out["data"].(map[string]any)["history"].(map[string]any)["id"].(string)
	}
	var raw string
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(raw), &body); err != nil {
		t.Fatal(err)
	}
	return h, id, body
}

func TestVaccinationDocumentationRevisionsRejectInventedInventoryReferences(t *testing.T) {
	for _, kind := range []string{"vaccination_history", "vaccination_recommendation", "vaccination_administration"} {
		t.Run(kind, func(t *testing.T) {
			h, id, body := vaccinationRetirementRevisionFixture(t, kind)
			for _, field := range []string{"productId", "quantity", "containerId", "lotId", "stockDiscrepancyId"} {
				body[field] = "invented"
				h.expectUpdate("records/"+id, core.JSON(map[string]any{"version": 1, "reason": "Correct notes", "body": body}), "invented-"+field, 409)
				delete(body, field)
			}
		})
	}
}

func TestVaccinationDocumentationRevisionsPreserveArchivedInventoryReferences(t *testing.T) {
	for _, kind := range []string{"vaccination_history", "vaccination_recommendation", "vaccination_administration"} {
		t.Run(kind, func(t *testing.T) {
			h, id, body := vaccinationRetirementRevisionFixture(t, kind)
			archived := map[string]any{"productId": "archived-product", "quantity": float64(1), "containerId": "archived-container", "lotId": "archived-lot", "stockDiscrepancyId": "archived-discrepancy"}
			for field, value := range archived {
				body[field] = value
			}
			if _, err := h.db.Exec(`UPDATE records SET body=? WHERE id=?`, core.JSON(body), id); err != nil {
				t.Fatal(err)
			}
			for field, value := range archived {
				body[field] = "changed"
				h.expectUpdate("records/"+id, core.JSON(map[string]any{"version": 1, "reason": "Correct notes", "body": body}), "changed-"+field, 409)
				body[field] = value
			}
			for field := range archived {
				delete(body, field)
			}
			body["doseAmount"], body["lotNumber"] = 0.75, "CORRECTED"
			if answers, ok := body["answers"].(map[string]any); ok {
				answers["doseAmount"], answers["lotNumber"] = 0.75, "CORRECTED"
			}
			child := h.update("records/"+id, core.JSON(map[string]any{"version": 1, "reason": "Correct clinical dose and lot", "body": body}), "clinical-correction")
			var raw string
			if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, child).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var revised map[string]any
			if err := json.Unmarshal([]byte(raw), &revised); err != nil {
				t.Fatal(err)
			}
			for field, value := range archived {
				if revised[field] != value {
					t.Errorf("archived %s changed or lost: %v", field, revised)
				}
			}
			if revised["doseAmount"] != 0.75 || revised["lotNumber"] != "CORRECTED" {
				t.Fatal("clinical dose or lot correction was lost", revised)
			}
		})
	}
}
