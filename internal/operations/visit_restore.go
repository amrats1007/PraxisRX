package operations

import (
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// Restoration keeps the original attendance, intake, charges and immutable
// cancellation history. Only its active queue position and operating day change.
func (s *Service) restoreVisit(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.restore", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		old, err := registeredVisitRow(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if old["status"] != "cancelled" {
			return nil, core.E("visit_not_cancelled", 409)
		}
		patient := old["patientId"].(string)
		root, err := canonicalPatient(ctx, tx, patient)
		if err != nil {
			return nil, err
		}
		var active int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE patient_id IN "+staffPatientFamily+" AND status IN ('waiting','in_room') AND "+core.OpenVisitSQL(""), root).Scan(&active); err != nil {
			return nil, err
		}
		if active != 0 {
			return nil, core.E("patient_already_arrived", 409)
		}
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM room_sessions WHERE visit_id=? AND exited_at IS NULL", id).Scan(&active); err != nil {
			return nil, err
		}
		if active != 0 {
			return nil, core.E("occupied_visit_cannot_cancel", 409)
		}
		appointment, _ := old["appointmentId"].(string)
		if appointment != "" {
			var status, bookedPatient string
			if err = tx.QueryRowContext(ctx, "SELECT status,patient_id FROM appointments WHERE id=?", appointment).Scan(&status, &bookedPatient); err != nil {
				return nil, err
			}
			if status != "cancelled" || bookedPatient != patient {
				return nil, core.E("conflict", 409)
			}
			if err = preventDuplicateFollowupRestore(ctx, tx, appointment); err != nil {
				return nil, err
			}
			var bookingDay, start string
			if err = tx.QueryRowContext(ctx, `SELECT COALESCE(bp.booking_day,''),a.start_at FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.id=?`, appointment).Scan(&bookingDay, &start); err != nil {
				return nil, err
			}
			bookingDay, err = appointmentCivilDay(bookingDay, start)
			if err != nil {
				return nil, err
			}
			if err = s.requirePatientBooking(ctx, tx, patient, bookingDay, appointment); err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, "UPDATE appointments SET status='confirmed',version=version+1 WHERE id=?", appointment); err != nil {
				return nil, err
			}
		}
		day, err := s.queueDay(ctx, tx)
		if err != nil {
			return nil, err
		}
		cohort, err := s.currentQueue(ctx, tx)
		if err != nil {
			return nil, err
		}
		var order int64 = 1
		for _, visit := range cohort {
			if next := visit["queueOrder"].(int64) + 1; visit["status"] == "waiting" && next > order {
				order = next
			}
		}
		reg := old["registration"].(map[string]any)
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES(?,?,?,?) ON CONFLICT(visit_id) DO UPDATE SET operating_day=excluded.operating_day`, id, day, reg["source"], reg["notes"]); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE visits SET status='waiting',queue_order=?,version=version+1 WHERE id=?", order, id); err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, patient, map[string]any{"action": "visit_restore", "visitId": id, "oldOperatingDay": reg["operatingDay"], "operatingDay": day, "oldQueueOrder": old["queueOrder"], "queueOrder": order, "cancellationReason": old["cancellationReason"]}); err != nil {
			return nil, err
		}
		if err = s.recordQueueOverride(ctx, tx, id, old["queueOrder"].(int64), order, "restore_cancelled_visit"); err != nil {
			return nil, err
		}
		return registeredVisitRow(ctx, tx, id)
	})
}
