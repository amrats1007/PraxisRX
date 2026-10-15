package store

import (
	"context"
	"database/sql"
)

// Patient numbers are a public registry reference. Original patient IDs remain
// authoritative for every foreign key, signed record and command receipt.
func applyPatientNumbers(ctx context.Context, tx *sql.Tx) ([]string, error) {
	if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS patient_numbers(
 number INTEGER PRIMARY KEY AUTOINCREMENT,
 patient_id TEXT NOT NULL UNIQUE REFERENCES patients(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS assign_patient_number AFTER INSERT ON patients
BEGIN INSERT INTO patient_numbers(patient_id) VALUES(NEW.id); END;`); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT p.id FROM patients p WHERE NOT EXISTS(SELECT 1 FROM patient_numbers n WHERE n.patient_id=p.id) ORDER BY p.created_at,p.id`)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	// Restrict insertion to missing identities: reopening must neither reassign
	// existing references nor advance the sequence for already numbered patients.
	if _, err = tx.ExecContext(ctx, `INSERT INTO patient_numbers(patient_id)
 SELECT p.id FROM patients p WHERE NOT EXISTS(SELECT 1 FROM patient_numbers n WHERE n.patient_id=p.id) ORDER BY p.created_at,p.id`); err != nil {
		return nil, err
	}
	return ids, nil
}
