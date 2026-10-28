package clinic

import "github.com/misktech/praxisrx/internal/core"

// Operational views retain only the catalog references needed to label their
// own records; a shared response does not grant sibling management datasets.
func projectStockApplications(actor core.Actor, data map[string]any) map[string]any {
	if actor.ApplicationLevels == nil {
		return data
	}
	read := func(id string) bool { return actor.ApplicationLevels[id] >= 1 }
	out := map[string]any{}
	for k, v := range data {
		out[k] = v
	}
	items := func(key string) []map[string]any { list, _ := data[key].([]map[string]any); return list }
	references := func(key string, fields ...string) []map[string]any {
		result := []map[string]any{}
		for _, item := range items(key) {
			copy := map[string]any{}
			for _, field := range fields {
				if value, ok := item[field]; ok {
					copy[field] = value
				}
			}
			result = append(result, copy)
		}
		return result
	}
	if !read("products") {
		out["products"] = references("products", "id", "name", "unit", "unitsPerContainer")
	}
	if !read("stock-receipts") {
		out["lots"] = []map[string]any{}
		if read("containers") || read("stock-reconciliation") || read("stock-movements") {
			out["lots"] = references("lots", "id", "productId", "lotNumber", "expiresAt")
		}
	}
	if !read("containers") && !read("stock-reconciliation") {
		out["containers"] = []map[string]any{}
	}
	if !read("stock-reconciliation") {
		out["discrepancies"] = []map[string]any{}
	}
	if !read("expiry-alerts") && !read("containers") {
		delete(out, "nearExpiryDays")
	}
	return out
}

func projectReportApplications(actor core.Actor, data map[string]any) map[string]any {
	if actor.ApplicationLevels == nil {
		return data
	}
	allowed := map[string]bool{"from": true, "to": true, "asOf": true, "sourceEventSequence": true}
	groups := map[string][]string{
		"report-visits":   {"visits", "patientVolume", "patientsRegistered", "appointmentCount", "cancelledAppointments", "noShows", "lateArrivals", "noShowRate", "unarrivedNoShows", "cancelledVisits", "visitsByDay", "visitsByStatus", "visitsByType", "appointmentsByStatus"},
		"report-queue":    {"queue", "roomMinutes", "queueWaitMinutes", "waitingCount"},
		"report-finance":  {"financial", "receiptsMinor", "refundsMinor", "chargesMinor", "allocationsMinor", "netAllocatedMinor", "outstandingMinor", "accountBalanceMinor", "unallocatedMinor", "netMinor"},
		"report-clinical": {"diagnoses", "doctorWorkload", "vaccinations", "clinicAdministrations", "historyEntries", "recommendations"},
		"report-stock":    {"inventory", "stockAlerts", "nearExpiryDays", "stockMovements", "stockFlow", "discrepancies"},
	}
	for app, keys := range groups {
		if actor.ApplicationLevels[app] >= 1 {
			for _, key := range keys {
				allowed[key] = true
			}
		}
	}
	out := map[string]any{}
	for key, value := range data {
		if allowed[key] {
			out[key] = value
		}
	}
	return out
}
