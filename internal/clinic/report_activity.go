package clinic

import (
	"context"
	"database/sql"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func reportVisitActivity(ctx context.Context, tx *sql.Tx, start, end time.Time, from, to string) (map[string]any, error) {
	byDay := []map[string]any{}
	positions := map[string]int{}
	for day := start; day.Before(end); day = time.Date(day.Year(), day.Month(), day.Day()+1, 0, 0, 0, 0, start.Location()) {
		key := day.Format("2006-01-02")
		positions[key] = len(byDay)
		byDay = append(byDay, map[string]any{"date": key, "visits": int64(0)})
	}
	// Aggregate UTC hours first, then assign their Cairo civil day. Grouping by
	// UTC date or the server's local timezone would move midnight visits.
	hours, err := rows(ctx, tx, `SELECT strftime('%Y-%m-%dT%H:00:00Z',arrived_at) AS hour,COUNT(*) AS visits FROM visits WHERE substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19) GROUP BY hour ORDER BY hour`, coreTime(start), coreTime(end))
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
	status, err := rows(ctx, tx, `SELECT status,COUNT(*) AS count FROM visits WHERE substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19) GROUP BY status ORDER BY count DESC,status`, coreTime(start), coreTime(end))
	if err != nil {
		return nil, err
	}
	types, err := rows(ctx, tx, `SELECT visit_type,COUNT(*) AS count FROM visits WHERE substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19) GROUP BY visit_type ORDER BY count DESC,visit_type`, coreTime(start), coreTime(end))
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
	appointments, err := rows(ctx, tx, `SELECT a.status,COUNT(*) AS count`+reportAppointments+periodAppointments+` GROUP BY a.status ORDER BY count DESC,a.status`, from, to, coreTime(start), coreTime(end))
	if err != nil {
		return nil, err
	}
	return map[string]any{"visitsByDay": byDay, "visitsByStatus": status, "visitsByType": types, "appointmentsByStatus": appointments}, nil
}
