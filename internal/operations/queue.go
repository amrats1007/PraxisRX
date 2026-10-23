package operations

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"sort"
	"time"
)

func (s *Service) queueDay(ctx context.Context, q queryer) (string, error) {
	day, _, _, err := s.operatingWindow(ctx, q)
	return day, err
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
	return s.compactWaitingPositions(ctx, tx, list, id)
}

// Reuse the cohort's existing order, including a reasoned manual order. Room
// occupants keep their historical rank but no longer reserve a waiting place.
func (s *Service) compactWaitingPositions(ctx context.Context, tx *sql.Tx, list []map[string]any, excludeID string) error {
	var rank int64
	for _, visit := range list {
		if visit["id"] == excludeID || visit["status"] != "waiting" {
			continue
		}
		rank++
		if visit["queueOrder"].(int64) != rank {
			if err := s.e.GuardDataMutation(ctx, tx, core.DataResource{ApplicationID: "visits", Type: "visit", ID: visit["id"].(string)}); err != nil {
				return err
			}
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
	err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM registry_history h WHERE json_extract(h.body,'$.action')='queue_override' AND EXISTS(SELECT 1 FROM json_each(h.body,'$.cohortVisitIds') j JOIN visits v ON v.id=j.value WHERE v.status='waiting' AND "+core.OpenVisitSQL("v")+")").Scan(&override)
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
			if err := s.e.GuardDataMutation(ctx, tx, core.DataResource{ApplicationID: "visits", Type: "visit", ID: visit["id"].(string)}); err != nil {
				return err
			}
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
	day, err := s.queueDay(ctx, tx)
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

// Lifecycle assignment is authoritative after activation, including legacy
// registrations whose calendar date differs from their assigned operating day.
// Unassigned visits retain the previous registration/arrival fallback.
const currentQueueCohortSQL = `(EXISTS(SELECT 1 FROM visit_lifecycle queue_lifecycle JOIN clinic_workday_state queue_workday ON queue_workday.active_id=queue_lifecycle.workday_id WHERE queue_lifecycle.visit_id=v.id AND queue_workday.singleton=1)
 OR (NOT EXISTS(SELECT 1 FROM visit_lifecycle queue_lifecycle WHERE queue_lifecycle.visit_id=v.id) AND (r.operating_day<=? OR (r.visit_id IS NULL AND julianday(v.arrived_at)<julianday(?)))))`

// Active visits continue across Cairo midnight until their saved next boundary.
// Future visits are excluded, including legacy arrival-only rows.
func (s *Service) currentQueue(ctx context.Context, q queryer) ([]map[string]any, error) {
	day, _, next, err := s.operatingWindow(ctx, q)
	if err != nil {
		return nil, err
	}
	return rows(ctx, q, `SELECT v.id,v.status,v.slot_at,v.arrived_at,v.queue_order FROM visits v LEFT JOIN visit_registration r ON r.visit_id=v.id WHERE `+core.OpenVisitSQL("v")+` AND v.status IN ('waiting','in_room') AND `+currentQueueCohortSQL+` ORDER BY v.queue_order,julianday(v.slot_at),julianday(v.arrived_at),v.id`, day, core.Time(next))
}
