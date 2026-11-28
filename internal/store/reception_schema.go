package store

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
	"github.com/misktech/praxisrx/internal/identity"
	"time"
	_ "time/tzdata"
)

//go:embed reception_schema.sql
var receptionSchema string

func applyReceptionSchema(ctx context.Context, tx *sql.Tx, newlyNumbered []string) error {
	if _, err := tx.ExecContext(ctx, receptionSchema); err != nil {
		return err
	}
	if err := applyBookingRequestDayOnly(ctx, tx); err != nil {
		return err
	}
	if err := applyPaymentMethodChoices(ctx, tx); err != nil {
		return err
	}
	if err := closeUnlinkedBookingRequests(ctx, tx); err != nil {
		return err
	}
	// Search terms now carry every spelling of each phone number ("+20 101…",
	// "0101…"); refresh existing patients once so older records match either.
	const phoneFormsMigration = "patient-search-phone-forms-v1"
	rows, err := tx.QueryContext(ctx, `SELECT id FROM patients WHERE id NOT IN (SELECT patient_id FROM patient_search_terms) OR NOT EXISTS (SELECT 1 FROM data_migrations WHERE key=?)`, phoneFormsMigration)
	if err != nil {
		return err
	}
	ids := append([]string{}, newlyNumbered...)
	seen := map[string]bool{}
	for _, id := range ids {
		seen[id] = true
	}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		if !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err = identity.RefreshPatientSearch(ctx, tx, id); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, phoneFormsMigration); err != nil {
		return err
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return err
	}
	rows, err = tx.QueryContext(ctx, `SELECT v.id,v.arrived_at,COALESCE(a.source,'walk-in'),COALESCE(a.notes,'') FROM visits v LEFT JOIN appointments a ON a.id=v.appointment_id WHERE v.id NOT IN (SELECT visit_id FROM visit_registration)`)
	if err != nil {
		return err
	}
	type registration struct{ id, day, source, notes string }
	visits := []registration{}
	for rows.Next() {
		var v registration
		var arrival string
		if err = rows.Scan(&v.id, &arrival, &v.source, &v.notes); err != nil {
			rows.Close()
			return err
		}
		at, parseErr := time.Parse(time.RFC3339Nano, arrival)
		if parseErr != nil {
			rows.Close()
			return fmt.Errorf("visit registration %s: %w", v.id, parseErr)
		}
		v.day = at.In(loc).Format("2006-01-02")
		visits = append(visits, v)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, v := range visits {
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES(?,?,?,?)`, v.id, v.day, v.source, v.notes); err != nil {
			return err
		}
	}
	return nil
}
