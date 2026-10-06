package operations

import (
	"context"
	"database/sql"
	"sort"
	"time"
)

func (s *Service) queueDay() (string, error) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return "", err
	}
	return s.e.Now().In(loc).Format("2006-01-02"), nil
}

// A reasoned override lasts while any of its waiting cohort remains on the same
// clinic day. Later arrivals append; an old day's override never controls today.
func (s *Service) autoOrderWaiting(ctx context.Context, tx *sql.Tx) error {
	day, err := s.queueDay()
	if err != nil {
		return err
	}
	var override int
	err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM registry_history h WHERE json_extract(h.body,'$.action')='queue_override' AND json_extract(h.body,'$.cohortDate')=? AND EXISTS(SELECT 1 FROM json_each(h.body,'$.cohortVisitIds') j JOIN visits v ON v.id=j.value WHERE v.status='waiting')", day).Scan(&override)
	if err != nil || override > 0 {
		return err
	}
	list, err := rows(ctx, tx, "SELECT id,slot_at,arrived_at,queue_order FROM visits WHERE status='waiting'")
	if err != nil {
		return err
	}
	sort.SliceStable(list, func(i, j int) bool {
		for _, key := range []string{"slotAt", "arrivedAt"} {
			a, _ := time.Parse(time.RFC3339Nano, list[i][key].(string))
			b, _ := time.Parse(time.RFC3339Nano, list[j][key].(string))
			if !a.Equal(b) {
				return a.Before(b)
			}
		}
		return list[i]["id"].(string) < list[j]["id"].(string)
	})
	for i, visit := range list {
		rank := int64(i + 1)
		if visit["queueOrder"].(int64) != rank {
			if _, err = tx.ExecContext(ctx, "UPDATE visits SET queue_order=?,version=version+1 WHERE id=?", rank, visit["id"]); err != nil {
				return err
			}
		}
	}
	return nil
}
func (s *Service) recordQueueOverride(ctx context.Context, tx *sql.Tx, id string, old, next int64, reason string) error {
	var patient string
	if err := tx.QueryRowContext(ctx, "SELECT patient_id FROM visits WHERE id=?", id).Scan(&patient); err != nil {
		return err
	}
	day, err := s.queueDay()
	if err != nil {
		return err
	}
	list, err := rows(ctx, tx, "SELECT id FROM visits WHERE status='waiting' ORDER BY queue_order,id")
	if err != nil {
		return err
	}
	ids := []string{}
	for _, visit := range list {
		ids = append(ids, visit["id"].(string))
	}
	return s.history(ctx, tx, patient, map[string]any{"action": "queue_override", "visitId": id, "oldQueueOrder": old, "queueOrder": next, "reason": reason, "cohortDate": day, "cohortVisitIds": ids})
}
