package operations

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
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

// Remove a waiting position without reapplying scheduled-time sorting or
// changing room, completed, future or cancelled visits. The caller cancels the
// removed visit in this same transaction.
func (s *Service) removeWaitingQueuePosition(ctx context.Context, tx *sql.Tx, id string) error {
	list, err := s.currentQueue(ctx, tx)
	if err != nil {
		return err
	}
	found := false
	for _, visit := range list {
		if visit["id"] == id && visit["status"] == "waiting" {
			found = true
			break
		}
	}
	if !found {
		return nil
	}
	return compactWaitingPositions(ctx, tx, list, id)
}

// Reuse the cohort's existing order, including a reasoned manual order. Room
// occupants keep their historical rank but no longer reserve a waiting place.
func compactWaitingPositions(ctx context.Context, tx *sql.Tx, list []map[string]any, excludeID string) error {
	var rank int64
	for _, visit := range list {
		if visit["id"] == excludeID || visit["status"] != "waiting" {
			continue
		}
		rank++
		if visit["queueOrder"].(int64) != rank {
			if _, err := tx.ExecContext(ctx, "UPDATE visits SET queue_order=?,version=version+1 WHERE id=?", rank, visit["id"]); err != nil {
				return err
			}
		}
	}
	return nil
}

// A reasoned override lasts while any of its waiting cohort remains active,
// including across midnight. Later arrivals append to that same queue.
func (s *Service) autoOrderWaiting(ctx context.Context, tx *sql.Tx) error {
	var override int
	err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM registry_history h WHERE json_extract(h.body,'$.action')='queue_override' AND EXISTS(SELECT 1 FROM json_each(h.body,'$.cohortVisitIds') j JOIN visits v ON v.id=j.value WHERE v.status='waiting')").Scan(&override)
	if err != nil || override > 0 {
		return err
	}
	list, err := s.currentQueue(ctx, tx)
	if err != nil {
		return err
	}
	waiting := list[:0]
	for _, v := range list {
		if v["status"] == "waiting" {
			waiting = append(waiting, v)
		}
	}
	list = waiting
	sort.SliceStable(list, func(i, j int) bool {
		for _, key := range []string{"slotAt", "arrivedAt"} {
			iValue, jValue := list[i][key].(string), list[j][key].(string)
			if key == "slotAt" {
				if iValue == "" {
					iValue = list[i]["arrivedAt"].(string)
				}
				if jValue == "" {
					jValue = list[j]["arrivedAt"].(string)
				}
			}
			a, _ := time.Parse(time.RFC3339Nano, iValue)
			b, _ := time.Parse(time.RFC3339Nano, jValue)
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
	list, err := s.currentQueue(ctx, tx)
	if err != nil {
		return err
	}
	ids := []string{}
	for _, visit := range list {
		if visit["status"] == "waiting" {
			ids = append(ids, visit["id"].(string))
		}
	}
	return s.history(ctx, tx, patient, map[string]any{"action": "queue_override", "visitId": id, "oldQueueOrder": old, "queueOrder": next, "reason": reason, "cohortDate": day, "cohortVisitIds": ids})
}

// Active visits continue across Cairo midnight without changing their original
// operating day. Future visits are excluded, including legacy arrival-only rows.
func (s *Service) currentQueue(ctx context.Context, q queryer) ([]map[string]any, error) {
	day, err := s.queueDay()
	if err != nil {
		return nil, err
	}
	start, err := clinicDay(day)
	if err != nil {
		return nil, err
	}
	next, err := nextClinicDay(start)
	if err != nil {
		return nil, err
	}
	return rows(ctx, q, `SELECT v.id,v.status,v.slot_at,v.arrived_at,v.queue_order FROM visits v LEFT JOIN visit_registration r ON r.visit_id=v.id WHERE v.status IN ('waiting','in_room') AND (r.operating_day<=? OR (r.visit_id IS NULL AND julianday(v.arrived_at)<julianday(?))) ORDER BY v.queue_order,julianday(v.slot_at),julianday(v.arrived_at),v.id`, day, core.Time(next))
}
