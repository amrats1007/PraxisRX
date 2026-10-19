package operations

import (
	"context"
	"database/sql"
	"errors"

	"github.com/misktech/praxisrx/internal/core"
)

// Booking complaints stay outside appointments so operational SELECT a.*
// readers cannot accidentally disclose clinical intake.
func saveAppointmentComplaint(ctx context.Context, tx *sql.Tx, id string, complaint *string) error {
	if complaint == nil {
		return nil // Older clients may edit scheduling without changing intake.
	}
	actor := core.ActorFrom(ctx)
	if actor.Portal != "staff" || !canAny(actor, "visits.intake|visits.intake.create|visits.intake.delete|clinical.write|clinical.create|clinical.delete") {
		return core.E("forbidden", 403)
	}
	current, err := receptionStoredActor(ctx, tx, actor.ID)
	if err != nil {
		return err
	}
	if !canAny(current, "visits.intake|visits.intake.create|visits.intake.delete|clinical.write|clinical.create|clinical.delete") {
		return core.E("forbidden", 403)
	}
	if len(*complaint) > 10000 {
		return core.E("invalid_input", 400)
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO appointment_intake(appointment_id,chief_complaint) VALUES(?,?)
 ON CONFLICT(appointment_id) DO UPDATE SET chief_complaint=excluded.chief_complaint`, id, *complaint)
	return err
}

func appointmentComplaint(ctx context.Context, q queryer, id string) (string, bool, error) {
	var complaint string
	err := q.QueryRowContext(ctx, `SELECT chief_complaint FROM appointment_intake WHERE appointment_id=?`, id).Scan(&complaint)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	return complaint, err == nil, err
}

func addAppointmentComplaints(ctx context.Context, q queryer, actor core.Actor, appointments []map[string]any) error {
	if actor.Portal != "staff" || !receptionPreparationRead(actor) {
		return nil
	}
	for _, appointment := range appointments {
		id, _ := appointment["id"].(string)
		complaint, saved, err := appointmentComplaint(ctx, q, id)
		if err != nil {
			return err
		}
		if !saved {
			// An untouched schedule edit must start with the same original
			// guardian intake that attendance will carry, rather than an empty
			// field that could be submitted as an explicit staff clear.
			err = q.QueryRowContext(ctx, `SELECT r.chief_complaint
 FROM booking_requests r JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
 JOIN appointments a ON a.id=r.appointment_id AND a.patient_id=r.patient_id AND a.actor_id=r.guardian_id AND a.source='guardian'
 WHERE r.appointment_id=? AND r.status='approved'`, id).Scan(&complaint)
			if errors.Is(err, sql.ErrNoRows) {
				continue // No recorded intake is different from an explicit clear.
			}
			if err != nil {
				return err
			}
		}
		appointment["chiefComplaint"] = complaint
	}
	return nil
}

func projectAppointmentComplaint(result any, actor core.Actor) any {
	if actor.Portal == "staff" && receptionPreparationRead(actor) {
		return result
	}
	row, ok := result.(map[string]any)
	if !ok {
		return result
	}
	projected := make(map[string]any, len(row))
	for key, value := range row {
		if key != "chiefComplaint" {
			projected[key] = value
		}
	}
	return projected
}
