package operations

import (
	"context"
	"database/sql"
	"errors"
	"strings"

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
	if actor.Portal != "staff" || !receptionPreparationRead(actor) || len(appointments) == 0 {
		return nil
	}
	byID := make(map[string][]map[string]any, len(appointments))
	ids := make([]string, 0, len(appointments))
	for _, appointment := range appointments {
		id, _ := appointment["id"].(string)
		if _, seen := byID[id]; !seen {
			ids = append(ids, id)
		}
		byID[id] = append(byID[id], appointment)
	}
	// A saved intake, even an explicit empty one, wins over the original request.
	complaints := make(map[string]string, len(ids))
	missing := []string{}
	for _, chunk := range idChunks(ids) {
		found, err := complaintsByAppointment(ctx, q, `SELECT appointment_id,chief_complaint FROM appointment_intake WHERE appointment_id IN (`+placeholders(len(chunk))+`)`, chunk)
		if err != nil {
			return err
		}
		for _, id := range chunk {
			if complaint, saved := found[id]; saved {
				complaints[id] = complaint
			} else {
				missing = append(missing, id)
			}
		}
	}
	// An untouched schedule edit must start with the same original guardian
	// intake that attendance will carry, rather than an empty field that could be
	// submitted as an explicit staff clear. No recorded intake leaves the field unset.
	for _, chunk := range idChunks(missing) {
		found, err := complaintsByAppointment(ctx, q, `SELECT r.appointment_id,r.chief_complaint
 FROM booking_requests r JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
 JOIN appointments a ON a.id=r.appointment_id AND a.patient_id=r.patient_id AND a.actor_id=r.guardian_id AND a.source='guardian'
 WHERE r.appointment_id IN (`+placeholders(len(chunk))+`) AND r.status='approved'`, chunk)
		if err != nil {
			return err
		}
		for id, complaint := range found {
			complaints[id] = complaint
		}
	}
	for id, complaint := range complaints {
		for _, appointment := range byID[id] {
			appointment["chiefComplaint"] = complaint
		}
	}
	return nil
}

// complaintsByAppointment keeps the first complaint returned for each appointment.
func complaintsByAppointment(ctx context.Context, q queryer, statement string, ids []string) (map[string]string, error) {
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	rs, err := q.QueryContext(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[string]string{}
	for rs.Next() {
		var id, complaint string
		if err := rs.Scan(&id, &complaint); err != nil {
			return nil, err
		}
		if _, seen := out[id]; !seen {
			out[id] = complaint
		}
	}
	return out, rs.Err()
}

func placeholders(n int) string { return strings.TrimSuffix(strings.Repeat("?,", n), ",") }

// idChunks bounds each IN list well below SQLite's bound-parameter limit.
func idChunks(ids []string) [][]string {
	const size = 500
	chunks := [][]string{}
	for len(ids) > size {
		chunks = append(chunks, ids[:size])
		ids = ids[size:]
	}
	if len(ids) > 0 {
		chunks = append(chunks, ids)
	}
	return chunks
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
