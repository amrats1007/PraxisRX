package clinic

import (
	"context"
	"database/sql"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func reportVisitActivity(ctx context.Context, tx *sql.Tx, start, end time.Time) (map[string]any, error) {
	a, b := coreTime(start), coreTime(end)
	byDay := []map[string]any{}
	positions := map[string]int{}
	for day := start; day.Before(end); day = time.Date(day.Year(), day.Month(), day.Day()+1, 0, 0, 0, 0, start.Location()) {
		key := day.Format("2006-01-02")
		positions[key] = len(byDay)
		byDay = append(byDay, map[string]any{"date": key, "visits": int64(0)})
	}
	// Aggregate UTC hours first, then assign their Cairo civil day. Grouping by
	// UTC date or the server's local timezone would move midnight visits.
	hours, err := rows(ctx, tx, `SELECT strftime('%Y-%m-%dT%H:00:00Z',arrived_at) AS hour,COUNT(*) AS visits FROM visits WHERE `+reportVisitPeriod+` GROUP BY hour ORDER BY hour`, a, b)
	if err != nil {
		return nil, err
	}
	for _, hour := range hours {
		value, valid := hour["hour"].(string)
		if !valid {
			return nil, core.E("report_invalid_timestamps", 409)
		}
		instant, err := parseTime(value)
		if err != nil {
			return nil, err
		}
		if index, ok := positions[instant.In(start.Location()).Format("2006-01-02")]; ok {
			byDay[index]["visits"] = byDay[index]["visits"].(int64) + hour["visits"].(int64)
		}
	}
	status, err := rows(ctx, tx, `SELECT status,COUNT(*) AS count FROM visits WHERE `+reportVisitPeriod+` GROUP BY status ORDER BY count DESC,status`, a, b)
	if err != nil {
		return nil, err
	}
	types, err := rows(ctx, tx, `SELECT visit_type,COUNT(*) AS count FROM visits WHERE `+reportVisitPeriod+` GROUP BY visit_type ORDER BY count DESC,visit_type`, a, b)
	if err != nil {
		return nil, err
	}
	var scheduleRaw string
	if err := tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='schedule'`).Scan(&scheduleRaw); err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	schedule, _ := core.DecodeJSON([]byte(scheduleRaw)).(map[string]any)
	definitions, _ := schedule["visitTypes"].([]any)
	for _, row := range types {
		for _, definition := range definitions {
			item, _ := definition.(map[string]any)
			if item["id"] == row["visitType"] {
				row["labelAr"], row["labelEn"] = item["nameAr"], item["nameEn"]
				break
			}
		}
	}
	// Walk from the period's distinct patients to their canonical roots. UNION
	// counts a root once and terminates even for a broken imported alias cycle.
	var patientVolume, registered int64
	err = tx.QueryRowContext(ctx, `WITH RECURSIVE participants(id) AS (
 SELECT DISTINCT patient_id FROM visits WHERE `+reportVisitPeriod+`
 ), family(id,canonical_id) AS (
 SELECT p.id,p.canonical_id FROM participants v JOIN patients p ON p.id=v.id
 UNION
 SELECT p.id,p.canonical_id FROM family f JOIN patients p ON p.id=f.canonical_id
 ) SELECT COUNT(*) FROM family WHERE canonical_id IS NULL`, a, b).Scan(&patientVolume)
	if err != nil {
		return nil, err
	}
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM patients WHERE "+periodCreated, a, b).Scan(&registered); err != nil {
		return nil, err
	}
	return map[string]any{"visitsByDay": byDay, "visitsByStatus": status, "visitsByType": types, "patientVolume": patientVolume, "patientsRegistered": registered}, nil
}

func reportBookingActivity(ctx context.Context, tx *sql.Tx, out map[string]any, from, to, start, end string) (int64, error) {
	bookings, err := rows(ctx, tx, reportAppointmentPeriod+`SELECT a.status,COUNT(*) AS count,COUNT(a.arrived_at) AS marked_arrived
 FROM period_appointments p JOIN appointments a ON a.id=p.id GROUP BY a.status ORDER BY count DESC,a.status`, from, to, start, end)
	if err != nil {
		return 0, err
	}
	var total, arrived, cancelled, noShows, lateArrivals int64
	for _, row := range bookings {
		count := row["count"].(int64)
		total += count
		switch row["status"] {
		case "arrived":
			arrived = count
		case "cancelled":
			cancelled = count
		case "no_show", "noshow":
			noShows += count
			lateArrivals += row["markedArrived"].(int64)
		}
		delete(row, "markedArrived")
	}
	rate := float64(0)
	if eligible := total - cancelled; eligible > 0 {
		rate = float64(noShows) / float64(eligible)
	}
	out["appointmentCount"], out["cancelledAppointments"] = total, cancelled
	out["noShows"], out["lateArrivals"], out["unarrivedNoShows"] = noShows, lateArrivals, noShows-lateArrivals
	out["noShowRate"], out["appointmentsByStatus"] = rate, bookings
	return arrived, nil
}
