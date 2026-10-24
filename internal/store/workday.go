package store

import (
	"context"
	"database/sql"
)

// Sidecars preserve every existing visit, financial row and room session.
func applyWorkday(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, `
 CREATE TABLE IF NOT EXISTS clinic_workdays(
  id TEXT PRIMARY KEY,day TEXT NOT NULL,starts_at TEXT NOT NULL UNIQUE,
  ends_at TEXT NOT NULL,next_day_at TEXT NOT NULL,definition TEXT NOT NULL,
  definition_version INTEGER NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS clinic_workday_state(
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),active_id TEXT NOT NULL REFERENCES clinic_workdays(id),
  observed_version INTEGER NOT NULL,pending_definition TEXT,pending_version INTEGER);
 CREATE TABLE IF NOT EXISTS visit_lifecycle(
  visit_id TEXT PRIMARY KEY REFERENCES visits(id),workday_id TEXT NOT NULL REFERENCES clinic_workdays(id),
  lifecycle TEXT NOT NULL CHECK(lifecycle IN ('open','closed')),closed_at TEXT,close_reason TEXT,
  CHECK((lifecycle='open' AND closed_at IS NULL) OR (lifecycle='closed' AND closed_at IS NOT NULL)));
 CREATE INDEX IF NOT EXISTS visit_lifecycle_workday ON visit_lifecycle(workday_id,lifecycle);
 CREATE INDEX IF NOT EXISTS visit_lifecycle_open ON visit_lifecycle(visit_id) WHERE lifecycle='open';
 CREATE TABLE IF NOT EXISTS workday_pending_visits(visit_id TEXT PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE);
 CREATE TRIGGER IF NOT EXISTS workday_track_visit AFTER INSERT ON visits BEGIN
  INSERT OR IGNORE INTO workday_pending_visits(visit_id) VALUES(NEW.id);
 END;
 INSERT OR IGNORE INTO workday_pending_visits(visit_id)
 SELECT v.id FROM visits v WHERE NOT EXISTS(SELECT 1 FROM visit_lifecycle l WHERE l.visit_id=v.id);
 CREATE TABLE IF NOT EXISTS room_session_closures(
  session_id TEXT PRIMARY KEY REFERENCES room_sessions(id),reason TEXT NOT NULL,executed_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS workday_closures(
  workday_id TEXT PRIMARY KEY REFERENCES clinic_workdays(id),closed_at TEXT NOT NULL,executed_at TEXT NOT NULL);
 `)
	return err
}
