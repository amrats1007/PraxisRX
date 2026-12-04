package clinic

import (
	"context"
	"database/sql"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

const ReportMaxDays = 366

type reportGroups uint8

const (
	reportVisits reportGroups = 1 << iota
	reportBookings
	reportQueue
	reportFinance
	reportClinical
	reportAll = reportVisits | reportBookings | reportQueue | reportFinance | reportClinical
)

type reportOptions struct {
	groups                reportGroups
	includeAllocationRows bool
	export                string
}

// ReportData supplies the complete legacy report in one read snapshot.
func ReportData(ctx context.Context, e *core.Engine, from, to string) (map[string]any, error) {
	return reportSnapshot(ctx, e, from, to, reportOptions{groups: reportAll, includeAllocationRows: true})
}

// ReportExportData reads only the selected dataset and provenance in one
// transaction. Detail exports fail explicitly when their row limit is exceeded.
func ReportExportData(ctx context.Context, e *core.Engine, from, to, kind string) (map[string]any, error) {
	var groups reportGroups
	switch kind {
	case "appointments", "no-shows", "noShows":
		groups = reportBookings
	case "patient-volume", "patientVolume", "daily-visits":
		groups = reportVisits
	case "queue":
		groups = reportQueue
	case "financial":
		groups = reportFinance
	case "diagnoses", "vaccinations", "workload", "doctorWorkload":
		groups = reportClinical
	}
	return reportSnapshot(ctx, e, from, to, reportOptions{groups: groups, export: kind})
}

func reportSnapshot(ctx context.Context, e *core.Engine, from, to string, options reportOptions) (map[string]any, error) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	if from == "" {
		from = e.Now().In(loc).Format("2006-01-02")
	}
	if to == "" {
		to = from
	}
	start, err := time.ParseInLocation("2006-01-02", from, loc)
	if err != nil {
		return nil, core.E("invalid_dates", 400)
	}
	last, err := time.ParseInLocation("2006-01-02", to, loc)
	if err != nil || last.Before(start) {
		return nil, core.E("invalid_dates", 400)
	}
	calendarStart, _ := time.Parse("2006-01-02", from)
	calendarEnd, _ := time.Parse("2006-01-02", to)
	if calendarEnd.Sub(calendarStart) > (ReportMaxDays-1)*24*time.Hour {
		return nil, core.E("invalid_dates", 400)
	}
	// Reconstruct civil midnight independently on Cairo's spring-forward day.
	end := time.Date(last.Year(), last.Month(), last.Day()+1, 0, 0, 0, 0, loc)
	tx, err := e.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var sequence int64
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(seq),0) FROM outbox").Scan(&sequence); err != nil {
		return nil, err
	}

	snapshotAt := e.Now()
	out := map[string]any{"from": from, "to": to, "asOf": coreTime(snapshotAt), "sourceEventSequence": sequence}
	if err = buildReportData(ctx, tx, out, start, end, snapshotAt, from, to, options); err != nil {
		return nil, err
	}
	out["metadata"].(map[string]any)["sourceEventSequence"] = sequence
	if options.export != "" {
		table, err := reportDetailTable(ctx, tx, options.export, from, to, coreTime(start), coreTime(end))
		if err != nil {
			return nil, err
		}
		if table != nil {
			out["exportTable"] = *table
		}
	}
	return out, nil
}

const reportFamilies = "WITH RECURSIVE family(root_id,id) AS (SELECT id,id FROM patients WHERE canonical_id IS NULL UNION SELECT f.root_id,p.id FROM patients p JOIN family f ON p.canonical_id=f.id) "
const periodCreated = "substr(created_at,1,19)>=substr(?,1,19) AND substr(created_at,1,19)<substr(?,1,19)"
const reportVisitPeriod = "substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19)"

// Saved booking days take precedence even for inactive positions. Only legacy
// appointments use the start-time range.
const reportAppointmentPeriod = `WITH period_appointments(id,booking_day,booking_order) AS (
 SELECT appointment_id,booking_day,booking_order FROM appointment_booking_positions WHERE booking_day>=? AND booking_day<=?
 UNION ALL
 SELECT a.id,NULL,NULL FROM appointments a WHERE substr(a.start_at,1,19)>=substr(?,1,19) AND substr(a.start_at,1,19)<substr(?,1,19)
   AND NOT EXISTS(SELECT 1 FROM appointment_booking_positions bp WHERE bp.appointment_id=a.id)
) `

func buildReportData(ctx context.Context, tx *sql.Tx, out map[string]any, start, end, snapshotAt time.Time, from, to string, options reportOptions) error {
	a, b := coreTime(start), coreTime(end)
	var visits, waiting, arrived int64
	if options.groups&reportVisits != 0 {
		activity, err := reportVisitActivity(ctx, tx, start, end)
		if err != nil {
			return err
		}
		for key, value := range activity {
			out[key] = value
		}
		for _, row := range activity["visitsByStatus"].([]map[string]any) {
			count := row["count"].(int64)
			visits += count
			switch row["status"] {
			case "waiting":
				waiting = count
			case "cancelled":
				out["cancelledVisits"] = count
			}
		}
		out["visits"] = visits
		if out["cancelledVisits"] == nil {
			out["cancelledVisits"] = int64(0)
		}
	} else if options.groups&reportQueue != 0 {
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*),COUNT(*) FILTER (WHERE status='waiting') FROM visits WHERE "+reportVisitPeriod, a, b).Scan(&visits, &waiting); err != nil {
			return err
		}
	}
	if options.groups&reportBookings != 0 {
		var err error
		arrived, err = reportBookingActivity(ctx, tx, out, from, to, a, b)
		if err != nil {
			return err
		}
	}
	if options.groups&reportQueue != 0 {
		if err := reportQueueActivity(ctx, tx, out, start, end, snapshotAt, waiting); err != nil {
			return err
		}
	}
	if options.groups&reportFinance != 0 {
		if err := reportFinanceActivity(ctx, tx, out, a, b, options.includeAllocationRows); err != nil {
			return err
		}
	}
	if options.groups&reportClinical != 0 {
		if err := reportClinicalActivity(ctx, tx, out, a, b); err != nil {
			return err
		}
	}
	return addReportMetricContract(ctx, tx, out, options.groups, from, to, a, b, visits, arrived)
}

func coreTime(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }
