package operations

import (
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

type queueReorderInput struct {
	Version       int64  `json:"version"`
	OperatingDay  string `json:"operatingDay"`
	AnchorVisitID string `json:"anchorVisitId"`
	AnchorVersion int64  `json:"anchorVersion"`
	Placement     string `json:"placement"`
	Reason        string `json:"reason"`
}

func (s *Service) queueReorder(w http.ResponseWriter, r *http.Request) {
	var in queueReorderInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.queue", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if in.Version < 1 || in.AnchorVersion < 1 || !req(in.AnchorVisitID) ||
			in.AnchorVisitID == id || in.OperatingDay == "" ||
			(in.Placement != "before" && in.Placement != "after") ||
			!req(in.Reason) || len(in.Reason) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		// Capture the cohort day once, inside a fresh command. Exact replays must
		// retain their original result even after midnight or a later room entry.
		day, err := s.queueDay()
		if err != nil {
			return nil, err
		}
		if in.OperatingDay != day {
			return nil, core.E("visit_operating_day_mismatch", 409)
		}
		for _, visit := range []struct {
			id      string
			version int64
		}{{id, in.Version}, {in.AnchorVisitID, in.AnchorVersion}} {
			if err := core.Version(tx, ctx, "visits", visit.id, visit.version); err != nil {
				return nil, err
			}
			var status string
			if err := tx.QueryRowContext(ctx, "SELECT status FROM visits WHERE id=?", visit.id).Scan(&status); err != nil {
				return nil, err
			}
			if status != "waiting" {
				return nil, core.E("visit_not_waiting", 409)
			}
			operatingDay, err := visitOperatingDay(ctx, tx, visit.id)
			if err != nil {
				return nil, err
			}
			if operatingDay != day {
				return nil, core.E("visit_operating_day_mismatch", 409)
			}
		}
		start, err := clinicDay(day)
		if err != nil {
			return nil, err
		}
		next, err := nextClinicDay(start)
		if err != nil {
			return nil, err
		}
		// Resolve anchors against the whole waiting cohort, regardless of the
		// caller's visible filters, sorting, page or gaps in existing ranks.
		cohort, err := rows(ctx, tx, `SELECT v.id,v.patient_id,v.queue_order FROM visits v LEFT JOIN visit_registration r ON r.visit_id=v.id
 WHERE v.status='waiting' AND (r.operating_day=? OR (r.visit_id IS NULL AND julianday(v.arrived_at)>=julianday(?) AND julianday(v.arrived_at)<julianday(?)))
 ORDER BY v.queue_order,julianday(v.slot_at),julianday(v.arrived_at),v.id`, day, core.Time(start), core.Time(next))
		if err != nil {
			return nil, err
		}
		oldIndex, anchorIndex := -1, -1
		var moved map[string]any
		oldPositions := make(map[string]int, len(cohort))
		ordered := make([]map[string]any, 0, len(cohort))
		for i, visit := range cohort {
			oldPositions[visit["id"].(string)] = i
			if visit["id"] == id {
				oldIndex, moved = i, visit
				continue
			}
			if visit["id"] == in.AnchorVisitID {
				anchorIndex = len(ordered)
			}
			ordered = append(ordered, visit)
		}
		if oldIndex < 0 || anchorIndex < 0 {
			return nil, core.E("conflict", 409)
		}
		targetIndex := anchorIndex
		if in.Placement == "after" {
			targetIndex++
		}
		// Semantic no-ops must not normalize gaps or enable a manual override.
		if targetIndex == oldIndex {
			return visitRow(ctx, tx, id)
		}
		ordered = append(ordered, nil)
		copy(ordered[targetIndex+1:], ordered[targetIndex:])
		ordered[targetIndex] = moved
		ids := make([]string, 0, len(ordered))
		for i, visit := range ordered {
			rank := int64(i + 1)
			ids = append(ids, visit["id"].(string))
			// A position change invalidates drag snapshots even when a gap made
			// the normalized numeric rank equal to the previous rank.
			if visit["queueOrder"].(int64) != rank || oldPositions[visit["id"].(string)] != i {
				if _, err := tx.ExecContext(ctx, "UPDATE visits SET queue_order=?,version=version+1 WHERE id=?", rank, visit["id"]); err != nil {
					return nil, err
				}
			}
		}
		if err := s.history(ctx, tx, moved["patientId"].(string), map[string]any{
			"action": "queue_override", "visitId": id,
			"oldQueueOrder": moved["queueOrder"], "queueOrder": targetIndex + 1,
			"reason": in.Reason, "cohortDate": day, "cohortVisitIds": ids,
			"anchorVisitId": in.AnchorVisitID, "anchorVersion": in.AnchorVersion, "placement": in.Placement,
		}); err != nil {
			return nil, err
		}
		return visitRow(ctx, tx, id)
	})
}
