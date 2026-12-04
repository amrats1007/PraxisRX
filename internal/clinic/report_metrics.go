package clinic

import (
	"context"
	"database/sql"
	"strings"
)

// ReportMetricDefinition is the versioned meaning of a scalar or table column.
// A metric result distinguishes measured zero from an absent denominator.
type ReportMetricDefinition struct {
	ID          string `json:"id"`
	Application string `json:"application"`
	Source      string `json:"source"`
	Period      string `json:"period"`
	Unit        string `json:"unit"`
	Denominator string `json:"denominator"`
	Exclusions  string `json:"exclusions"`
}

func addReportMetricContract(ctx context.Context, tx *sql.Tx, out map[string]any, groups reportGroups, from, to, start, end string, visits, arrived int64) error {
	definitions := []ReportMetricDefinition{}
	results := map[string]any{}
	add := func(id, app, source, period, unit, denominator, exclusions string, value any, sample, unknown, excluded int64, divisor *int64) {
		definitions = append(definitions, ReportMetricDefinition{id, app, source, period, unit, denominator, exclusions})
		availability := "available"
		var d any
		if divisor != nil {
			d = *divisor
			if *divisor == 0 {
				value = nil
				availability = "no_denominator"
			}
		}
		results[id] = map[string]any{"value": value, "availability": availability, "denominator": d, "sampleCount": sample, "unknownCount": unknown, "excludedCount": excluded}
	}
	count := func(query string, args ...any) (int64, error) {
		var n int64
		err := tx.QueryRowContext(ctx, query, args...).Scan(&n)
		return n, err
	}
	n := func(key string) int64 { value, _ := out[key].(int64); return value }
	bookings := n("appointmentCount")
	resolved := arrived + n("noShows")
	unknown := bookings - n("cancelledAppointments") - resolved
	if groups&reportBookings != 0 {
		add("noShowRate", "report-visits", "appointments.status", "booking_day or legacy start_at in Cairo period", "ratio", "arrived + no_show/noshow", "cancelled and unresolved; late arrivals remain marked no-show", float64(n("noShows"))/float64(max(int64(1), resolved)), bookings, unknown, n("cancelledAppointments"), &resolved)
	}
	for _, item := range []struct {
		id, source, period, unit, exclusions string
		sample                               int64
	}{
		{"visits", "visits.arrived_at", "arrival in Cairo period", "visits", "none; includes subsequently cancelled visits", visits},
		{"patientVolume", "visits and canonical patient family", "arrival in Cairo period", "patients", "duplicate visits and merged aliases", visits},
		{"patientsRegistered", "patients.created_at", "created in Cairo period", "registrations", "none; includes registrations later merged", n("patientsRegistered")},
		{"appointmentCount", "appointments and booking positions", "booking_day or legacy start_at in Cairo period", "bookings", "none; cancellations included", bookings},
		{"cancelledAppointments", "appointments.status=cancelled", "booking_day or legacy start_at in Cairo period", "bookings", "all other statuses", bookings},
		{"noShows", "appointments.status=no_show/noshow", "booking_day or legacy start_at in Cairo period", "bookings", "all other statuses; includes subsequently arrived no-shows", bookings},
		{"lateArrivals", "no_show/noshow with arrived_at", "booking_day or legacy start_at in Cairo period", "bookings", "no-shows without arrival", bookings},
		{"unarrivedNoShows", "no_show/noshow without arrived_at", "booking_day or legacy start_at in Cairo period", "bookings", "subsequently arrived no-shows", bookings},
		{"cancelledVisits", "visits.status=cancelled", "arrival in Cairo period", "visits", "all other statuses", visits},
	} {
		if value, ok := out[item.id]; ok {
			add(item.id, "report-visits", item.source, item.period, item.unit, "not applicable", item.exclusions, value, item.sample, 0, 0, nil)
		}
	}
	if groups&reportBookings != 0 {
		add("arrivedAppointments", "report-visits", "appointments.status=arrived", "booking_day or legacy start_at in Cairo period", "bookings", "not applicable", "other statuses; late no-shows separately reported", arrived, bookings, 0, 0, nil)
		add("unresolvedAppointments", "report-visits", "appointments.status", "booking_day or legacy start_at in Cairo period", "bookings", "not applicable", "arrived, no_show/noshow and cancelled", unknown, bookings, unknown, 0, nil)
	}
	if groups&reportQueue != 0 {
		q := out["queue"].(map[string]any)
		qn := func(key string) int64 {
			switch value := q[key].(type) {
			case int:
				return int64(value)
			case int64:
				return value
			}
			return 0
		}
		samples, invalid := qn("waitSampleCount"), qn("invalidIntervals")
		for _, key := range []string{"enteredCount", "completedCount", "waitingCount", "waitSampleCount", "waitMinutes", "averageWaitMinutes", "p95WaitMinutes", "roomMinutes", "invalidIntervals"} {
			source, period, unit, exclusions, sample := "room_sessions", "entry in Cairo period", "sessions", "none", qn("enteredCount")
			var divisor *int64
			if strings.Contains(key, "Minutes") {
				unit = "minutes"
			}
			if key == "completedCount" {
				period = "exit in Cairo period"
				exclusions = "automatic releases excluded"
				sample = qn("completedCount")
			}
			if key == "waitingCount" {
				source = "visits.status=waiting"
				period = "current state of arrivals in Cairo period"
				unit = "visits"
				sample = visits
			}
			if key == "roomMinutes" {
				period = "overlap with Cairo period, capped at snapshotAt for open sessions"
				exclusions = "nonpositive overlap"
				sample = qn("roomSessionSampleCount")
			}
			unresolved, excluded := int64(0), int64(0)
			if key == "waitSampleCount" || key == "waitMinutes" || key == "averageWaitMinutes" || key == "p95WaitMinutes" || key == "invalidIntervals" {
				source = "first room entry minus visit arrival"
				exclusions = "re-entry and entry before arrival"
				sample = samples + invalid
				unresolved, excluded = invalid, invalid
			}
			denominator := "not applicable"
			if key == "averageWaitMinutes" || key == "p95WaitMinutes" {
				divisor = &samples
				denominator = "valid first-entry waiting samples"
			}
			if key == "waitSampleCount" || key == "invalidIntervals" {
				unit = "samples"
			}
			add("queue."+key, "report-queue", source, period, unit, denominator, exclusions, q[key], sample, unresolved, excluded, divisor)
		}
	}
	if groups&reportFinance != 0 {
		financial := out["financial"].(map[string]any)
		for _, item := range []struct{ key, source, column, filter, period string }{
			{"chargesMinor", "charges", "created_at", "", "created in Cairo period"},
			{"receiptsMinor", "payments", "created_at", "", "created in Cairo period"},
			{"refundsMinor", "refunds", "executed_at", "status='executed' AND ", "executed in Cairo period"},
			{"allocationsMinor", "payment_allocations", "created_at", "", "created in Cairo period"},
			{"netAllocatedMinor", "payment_allocations", "", "", "all-time current snapshot"},
			{"outstandingMinor", "charges", "", "original_id IS NULL AND ", "all-time current snapshot"},
			{"unallocatedMinor", "payments", "", "", "all-time current snapshot"},
			{"accountBalanceMinor", "charges", "", "", "all-time current snapshot"},
			{"netMinor", "payments", "created_at", "", "receipts minus executed refunds in Cairo period"},
		} {
			query := "SELECT COUNT(*) FROM " + item.source + " WHERE " + item.filter + "1=1"
			args := []any{}
			if item.column != "" {
				query += " AND substr(" + item.column + ",1,19)>=substr(?,1,19) AND substr(" + item.column + ",1,19)<substr(?,1,19)"
				args = []any{start, end}
			}
			if item.key == "netMinor" {
				query = "SELECT (SELECT COUNT(*) FROM payments WHERE " + periodCreated + ")+(SELECT COUNT(*) FROM refunds WHERE status='executed' AND substr(executed_at,1,19)>=substr(?,1,19) AND substr(executed_at,1,19)<substr(?,1,19))"
				args = []any{start, end, start, end}
			}
			if item.key == "accountBalanceMinor" {
				query = "SELECT (SELECT COUNT(*) FROM charges)+(SELECT COUNT(*) FROM payments)+(SELECT COUNT(*) FROM refunds WHERE status='executed')"
			}
			if item.key == "unallocatedMinor" {
				query = "SELECT (SELECT COUNT(*) FROM payments)+(SELECT COUNT(*) FROM payment_allocations)+(SELECT COUNT(*) FROM refunds WHERE status='executed')"
			}
			sample, err := count(query, args...)
			if err != nil {
				return err
			}
			source := item.source
			if item.key == "netMinor" || item.key == "accountBalanceMinor" || item.key == "unallocatedMinor" {
				source = "payments, charges, executed refunds and allocations as applicable"
			}
			add("financial."+item.key, "report-finance", source, item.period, "EGP_minor", "not applicable", "pending/rejected refunds excluded; signed adjustments retained", financial[item.key], sample, 0, 0, nil)
		}
	}
	if groups&reportClinical != 0 {
		v := out["vaccinations"].(map[string]any)
		for _, key := range []string{"clinicAdministrations", "historyEntries", "outsideEntries"} {
			var sample int64
			switch value := v[key].(type) {
			case int:
				sample = int64(value)
			case int64:
				sample = value
			}
			period := "original root registration created in Cairo period; latest saved revision"
			add("vaccinations."+key, "report-clinical", "latest saved vaccination records; legacy product registrations", period, "registrations", "not applicable", "superseded and unsaved records; history is not clinic administration", v[key], sample, 0, 0, nil)
		}
	}
	for _, item := range []struct{ id, source, period, unit, exclusions string }{
		{"visitsByDay.visits", "visits.arrived_at", "Cairo arrival civil day", "visits", "none"},
		{"visitsByStatus.count", "visits.status", "arrival in Cairo period; current status", "visits", "none"},
		{"visitsByType.count", "visits.visit_type", "arrival in Cairo period", "visits", "none"},
		{"appointmentsByStatus.count", "appointments.status", "booking_day or legacy start_at in Cairo period", "bookings", "none"},
		{"diagnoses.count", "latest saved record diagnosis labels per visit or standalone record and stage", "visit arrival or standalone record created in Cairo period", "visits_or_records", "duplicate diagnosis+stage within same visit, superseded/unsaved records; missing labels omitted"},
		{"doctorWorkload.finishedVisits", "audit visit.finish distinct resource per actor", "audit created in Cairo period", "visits", "duplicate finish audit for same actor and resource"},
		{"doctorWorkload.savedRecords", "records.created_by", "record created in Cairo period", "records", "none; includes revisions and all record statuses"},
		{"vaccinations.byProduct.administrations", "latest saved vaccination registrations", "original registration created in Cairo period", "registrations", "superseded and unsaved records"},
		{"vaccinations.byProduct.units", "legacy recorded vaccination quantity", "original registration created in Cairo period", "recorded_legacy_unit", "no unit inferred; not a dose-volume total"},
		{"vaccinations.byProduct.doseAmount", "saved dose amount and unit", "original registration created in Cairo period", "recorded_dose_unit", "no unit conversion or missing amount substitution"},
		{"financial.receiptsByMethod.count", "payments.method", "created in Cairo period", "payments", "none"},
		{"financial.receiptsByMethod.totalMinor", "payments.amount_minor by method", "created in Cairo period", "EGP_minor", "none"},
	} {
		app, group := "report-clinical", reportClinical
		switch {
		case strings.HasPrefix(item.id, "visits"):
			app, group = "report-visits", reportVisits
		case strings.HasPrefix(item.id, "appointments"):
			app, group = "report-visits", reportBookings
		case strings.HasPrefix(item.id, "financial"):
			app, group = "report-finance", reportFinance
		}
		if groups&group != 0 {
			definitions = append(definitions, ReportMetricDefinition{item.id, app, item.source, item.period, item.unit, "not applicable", item.exclusions})
		}
	}
	out["metricDictionary"], out["metricResults"] = definitions, results
	out["metadata"] = map[string]any{"dictionaryVersion": "2026-11-14.1", "snapshotAt": out["asOf"], "timezone": "Africa/Cairo", "scope": "all_matching_rows", "filters": map[string]string{"from": from, "to": to}, "snapshotBoundary": "single SQLite read transaction; independent requests may differ"}
	return nil
}
