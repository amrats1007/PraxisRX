package store

import (
	"context"
	"database/sql"
)

// Guardians request a day; the clinic team picks the time when it books.
// Existing databases gain the marker without changing stored requests, which
// keep the exact time they were sent with.
func applyBookingRequestDayOnly(ctx context.Context, tx *sql.Tx) error {
	columns, err := tx.QueryContext(ctx, "PRAGMA table_info(booking_requests)")
	if err != nil {
		return err
	}
	present := false
	for columns.Next() {
		var ordinal, notNull, primaryKey int
		var name, kind string
		var defaultValue any
		if err = columns.Scan(&ordinal, &name, &kind, &notNull, &defaultValue, &primaryKey); err != nil {
			columns.Close()
			return err
		}
		if name == "day_only" {
			present = true
		}
	}
	err = columns.Err()
	columns.Close()
	if err != nil || present {
		return err
	}
	_, err = tx.ExecContext(ctx, "ALTER TABLE booking_requests ADD COLUMN day_only INTEGER NOT NULL DEFAULT 0 CHECK(day_only IN (0,1))")
	return err
}
