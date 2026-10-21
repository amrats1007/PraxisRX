package operations

import (
	"context"
	"database/sql"
	"errors"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

// Separate from organizational notes and guardian-facing appointment rows.
// A nil note preserves the current value; an explicit empty string clears it.
func saveDoctorNote(ctx context.Context, tx *sql.Tx, scope, id string, note *string) error {
	if note == nil {
		return nil
	}
	if core.ActorFrom(ctx).Portal != "staff" {
		return core.E("forbidden", 403)
	}
	if len(*note) > 10000 {
		return core.E("invalid_input", 400)
	}
	query := `INSERT INTO appointment_doctor_notes(appointment_id,note) VALUES(?,?) ON CONFLICT(appointment_id) DO UPDATE SET note=excluded.note`
	if scope == "visit" {
		query = `INSERT INTO visit_doctor_notes(visit_id,note) VALUES(?,?) ON CONFLICT(visit_id) DO UPDATE SET note=excluded.note`
	}
	_, err := tx.ExecContext(ctx, query, id, *note)
	return err
}

func appointmentDoctorNote(ctx context.Context, q queryer, id string) (string, error) {
	var note string
	err := q.QueryRowContext(ctx, `SELECT note FROM appointment_doctor_notes WHERE appointment_id=?`, id).Scan(&note)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return note, err
}

func addAppointmentDoctorNotes(ctx context.Context, q queryer, actor core.Actor, appointments []map[string]any) error {
	if actor.Portal != "staff" || len(appointments) == 0 {
		return nil
	}
	ids := make([]any, 0, len(appointments))
	byID := make(map[string]map[string]any, len(appointments))
	for _, row := range appointments {
		id := row["id"].(string)
		row["doctorNote"] = ""
		ids = append(ids, id)
		byID[id] = row
	}
	placeholders := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	notes, err := rows(ctx, q, `SELECT appointment_id,note FROM appointment_doctor_notes WHERE appointment_id IN (`+placeholders+`)`, ids...)
	if err != nil {
		return err
	}
	for _, note := range notes {
		byID[note["appointmentId"].(string)]["doctorNote"] = note["note"]
	}
	return nil
}
