package clinic

import "github.com/misktech/praxisrx/internal/core"

func projectReportApplications(actor core.Actor, data map[string]any) map[string]any {
	if actor.ApplicationLevels == nil {
		return data
	}
	allowed := map[string]bool{"from": true, "to": true, "asOf": true, "sourceEventSequence": true, "metadata": true}
	groups := map[string][]string{
		"report-visits":   {"visits", "patientVolume", "patientsRegistered", "appointmentCount", "cancelledAppointments", "noShows", "lateArrivals", "noShowRate", "unarrivedNoShows", "cancelledVisits", "visitsByDay", "visitsByStatus", "visitsByType", "appointmentsByStatus"},
		"report-queue":    {"queue", "roomMinutes", "queueWaitMinutes", "waitingCount"},
		"report-finance":  {"financial", "receiptsMinor", "refundsMinor", "chargesMinor", "allocationsMinor", "netAllocatedMinor", "outstandingMinor", "accountBalanceMinor", "unallocatedMinor", "netMinor"},
		"report-clinical": {"diagnoses", "doctorWorkload", "vaccinations", "clinicAdministrations", "historyEntries", "recommendations"},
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
	if dictionary, ok := data["metricDictionary"].([]ReportMetricDefinition); ok {
		visible := []ReportMetricDefinition{}
		metrics := map[string]any{}
		values, _ := data["metricResults"].(map[string]any)
		for _, definition := range dictionary {
			if actor.ApplicationLevels[definition.Application] >= 1 {
				visible = append(visible, definition)
				if value, exists := values[definition.ID]; exists {
					metrics[definition.ID] = value
				}
			}
		}
		out["metricDictionary"], out["metricResults"] = visible, metrics
	}
	return out
}
