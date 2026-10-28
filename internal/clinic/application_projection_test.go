package clinic

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestManagedStockProjectionSeparatesSiblingDataFromDisplayReferences(t *testing.T) {
	data := map[string]any{
		"products":      []map[string]any{{"id": "p", "name": "Product", "unit": "dose", "unitsPerContainer": 10, "lowStock": 12, "totalBalance": 40, "balance": 30}},
		"lots":          []map[string]any{{"id": "l", "productId": "p", "lotNumber": "LOT", "expiresAt": "2030-01-01", "balance": 40, "version": 2}},
		"containers":    []map[string]any{{"id": "c", "lotId": "l", "balance": 10}},
		"discrepancies": []map[string]any{{"id": "private-discrepancy", "reason": "private"}}, "nearExpiryDays": 30,
	}
	products := projectStockApplications(core.Actor{ApplicationLevels: map[string]int{"products": 1}}, data)
	if len(products["products"].([]map[string]any)) != 1 || len(products["containers"].([]map[string]any)) != 0 || len(products["lots"].([]map[string]any)) != 0 || len(products["discrepancies"].([]map[string]any)) != 0 {
		t.Fatal("product access leaked sibling collections", products)
	}
	containers := projectStockApplications(core.Actor{ApplicationLevels: map[string]int{"containers": 1}}, data)
	if p := containers["products"].([]map[string]any)[0]; p["name"] != "Product" || p["totalBalance"] != nil || p["lowStock"] != nil {
		t.Fatal("reference metadata exposed product management data", p)
	}
	if len(containers["containers"].([]map[string]any)) != 1 || len(containers["discrepancies"].([]map[string]any)) != 0 {
		t.Fatal("container projection", containers)
	}
	if data["products"].([]map[string]any)[0]["lowStock"] != 12 {
		t.Fatal("projection mutated source")
	}
	legacy := projectStockApplications(core.Actor{}, data)
	if len(legacy["lots"].([]map[string]any)) != 1 {
		t.Fatal("legacy projection changed")
	}
}

func TestManagedReportProjectionDoesNotExposeOtherReportApplications(t *testing.T) {
	data := map[string]any{"from": "2026-10-01", "to": "2026-10-02", "visits": 2, "visitsByDay": []any{"private activity"}, "queue": map[string]any{"waitingCount": 1}, "receiptsMinor": 1200, "financial": map[string]any{"netMinor": 1200}, "diagnoses": []any{"private"}, "inventory": []any{"private"}}
	out := projectReportApplications(core.Actor{ApplicationLevels: map[string]int{"report-visits": 1}}, data)
	if out["visits"] != 2 || out["receiptsMinor"] != nil || out["financial"] != nil || out["diagnoses"] != nil || out["inventory"] != nil || out["queue"] != nil {
		t.Fatal("report scope escaped", out)
	}
	if out["visitsByDay"] == nil {
		t.Fatal("visit activity missing from authorized report")
	}
	if projectReportApplications(core.Actor{ApplicationLevels: map[string]int{"report-queue": 1}}, data)["visitsByDay"] != nil {
		t.Fatal("queue access exposed visit activity")
	}
}
