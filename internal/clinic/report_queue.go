package clinic

import (
	"context"
	"database/sql"
	"math"
	"sort"
	"time"
)

func reportQueueActivity(ctx context.Context, tx *sql.Tx, out map[string]any, start, end, snapshotAt time.Time, waitingCount int64) error {
	a, b := coreTime(start), coreTime(end)
	sessions, err := rows(ctx, tx, "SELECT rs.entered_at,rs.exited_at,v.arrived_at,NOT EXISTS(SELECT 1 FROM room_sessions prior WHERE prior.visit_id=rs.visit_id AND (julianday(prior.entered_at)<julianday(rs.entered_at) OR (julianday(prior.entered_at)=julianday(rs.entered_at) AND prior.id<rs.id))) AS first_entry,EXISTS(SELECT 1 FROM room_session_closures automatic WHERE automatic.session_id=rs.id) AS automatic_release FROM room_sessions rs JOIN visits v ON v.id=rs.visit_id WHERE substr(rs.entered_at,1,19)<substr(?,1,19) AND (substr(rs.exited_at,1,19) IS NULL OR substr(rs.exited_at,1,19)>=substr(?,1,19))", b, a)
	if err != nil {
		return err
	}
	var roomMinutes, waitTotal float64
	var enteredCount, completedCount, invalidIntervals int
	waits := []float64{}
	for _, session := range sessions {
		entered, err := parseTime(session["enteredAt"].(string))
		if err != nil {
			return err
		}
		exited := snapshotAt
		if value, ok := session["exitedAt"].(string); ok {
			exited, err = parseTime(value)
			if err != nil {
				return err
			}
			if session["automaticRelease"] != int64(1) && !exited.Before(start) && exited.Before(end) {
				completedCount++
			}
		}
		left, right := entered, exited
		if left.Before(start) {
			left = start
		}
		if right.After(end) {
			right = end
		}
		if right.After(left) {
			roomMinutes += right.Sub(left).Minutes()
		}
		if !entered.Before(start) && entered.Before(end) {
			enteredCount++
			if session["firstEntry"] != int64(1) {
				continue
			}
			arrived, err := parseTime(session["arrivedAt"].(string))
			if err != nil {
				return err
			}
			if entered.Before(arrived) {
				invalidIntervals++
				continue
			}
			wait := entered.Sub(arrived).Minutes()
			waits = append(waits, wait)
			waitTotal += wait
		}
	}
	average, p95 := float64(0), float64(0)
	if len(waits) > 0 {
		average = waitTotal / float64(len(waits))
		sort.Float64s(waits)
		p95 = waits[int(math.Ceil(float64(len(waits))*0.95))-1]
	}
	out["queue"] = map[string]any{"enteredCount": enteredCount, "completedCount": completedCount, "waitingCount": waitingCount, "waitMinutes": waitTotal, "averageWaitMinutes": average, "p95WaitMinutes": p95, "waitSampleCount": len(waits), "roomMinutes": roomMinutes, "roomSessionSampleCount": len(sessions), "invalidIntervals": invalidIntervals}
	out["roomMinutes"] = roomMinutes
	out["queueWaitMinutes"] = waitTotal
	return nil
}
