package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

const notificationCurationMigration = "notification-curation-v1"

// applyNotificationCuration keeps only notifications of the curated kinds and
// moves the clinic to the simple policy. The action lists are frozen here: this
// released migration never follows later changes to the live kind table.
//
// Removed from every notification centre and the log: decisions that were never
// delivered, routine and administrative events, a recipient's own actions,
// rows a command added for other bookings or automatic messages, and refund
// outcomes for anyone but the requester. The outbox and audit are untouched.
func applyNotificationCuration(ctx context.Context, tx *sql.Tx) error {
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, notificationCurationMigration).Scan(&applied); err != nil || applied {
		return err
	}
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE notification_curation_drop(user_id TEXT NOT NULL,event_id TEXT NOT NULL,PRIMARY KEY(user_id,event_id))`); err != nil {
		return err
	}
	defer tx.ExecContext(ctx, `DROP TABLE IF EXISTS temp.notification_curation_drop`)
	if _, err := tx.ExecContext(ctx, `
INSERT OR IGNORE INTO notification_curation_drop
SELECT d.user_id,d.event_id FROM notification_decisions d
LEFT JOIN users u ON u.id=d.user_id LEFT JOIN outbox o ON o.id=d.event_id
WHERE d.decision<>'delivered' OR d.bell=0 OR u.id IS NULL OR o.id IS NULL OR o.actor_id=d.user_id
 OR NOT ((u.portal='staff' AND o.action IN ('booking_request.create','booking_request.update','booking_request.cancel','refund.request','refund.visit.request','refund.approve','refund.reject','refund.execute','test.guardian_submit','conversation.message'))
      OR (u.portal='guardian' AND o.action IN ('booking_request.approve','appointment.book','appointment.update','appointment.swap','appointment.cancel','test.result','record.create','record.vaccination_encounter','refund.approve','refund.reject','refund.execute','conversation.message')))
 OR (o.action IN ('refund.approve','refund.reject','refund.execute') AND NOT EXISTS(SELECT 1 FROM refunds f WHERE f.id=o.resource AND f.requested_by=d.user_id))
 OR (o.action IN ('appointment.update','conversation.message') AND NOT EXISTS(SELECT 1 FROM commands c WHERE c.actor_id=o.actor_id AND c.action=o.action AND c.resource=o.resource AND c.created_at=o.created_at));
DELETE FROM notification_decisions WHERE (user_id,event_id) IN (SELECT user_id,event_id FROM notification_curation_drop);
DELETE FROM notification_reads WHERE (user_id,event_id) IN (SELECT user_id,event_id FROM notification_curation_drop);
DELETE FROM notification_unread WHERE (user_id,event_id) IN (SELECT user_id,event_id FROM notification_curation_drop);
-- Read marks and unread entries whose notification no longer exists, such as
-- reads recorded before decisions were kept, describe nothing in any bell.
DELETE FROM notification_reads WHERE NOT EXISTS(SELECT 1 FROM notification_decisions d WHERE d.user_id=notification_reads.user_id AND d.event_id=notification_reads.event_id);
DELETE FROM notification_unread WHERE NOT EXISTS(SELECT 1 FROM notification_decisions d WHERE d.user_id=notification_unread.user_id AND d.event_id=notification_unread.event_id);`); err != nil {
		return err
	}
	if err := convertNotificationPolicy(ctx, tx); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, notificationCurationMigration)
	return err
}

// convertNotificationPolicy appends a simple-policy version from the next event
// on. The master switch, portals and valid quiet hours carry over; every curated
// kind starts on, with on-screen popups and without sound. Rule exceptions,
// temporary mutes and presentation settings no longer exist.
func convertNotificationPolicy(ctx context.Context, tx *sql.Tx) error {
	var version int64
	var raw string
	err := tx.QueryRowContext(ctx, `SELECT version,policy FROM notification_policy_versions ORDER BY version DESC LIMIT 1`).Scan(&version, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		// A new database: the server installs the simple policy itself.
		return nil
	}
	if err != nil {
		return err
	}
	var old struct {
		Schema  int  `json:"schema"`
		Enabled bool `json:"enabled"`
		Portals struct {
			Staff    bool `json:"staff"`
			Guardian bool `json:"guardian"`
		} `json:"portals"`
		Quiet struct {
			Enabled bool   `json:"enabled"`
			Start   string `json:"start"`
			End     string `json:"end"`
		} `json:"quiet"`
	}
	if err = json.Unmarshal([]byte(raw), &old); err != nil {
		return err
	}
	if old.Schema >= 2 {
		return nil
	}
	clock := func(value string) bool {
		v, err := time.Parse("15:04", value)
		return err == nil && v.Format("15:04") == value
	}
	quiet := map[string]any{"enabled": false, "start": "22:00", "end": "08:00"}
	if clock(old.Quiet.Start) && clock(old.Quiet.End) && (!old.Quiet.Enabled || old.Quiet.Start != old.Quiet.End) {
		quiet = map[string]any{"enabled": old.Quiet.Enabled, "start": old.Quiet.Start, "end": old.Quiet.End}
	}
	policy, err := json.Marshal(map[string]any{
		"schema": 2, "enabled": old.Enabled,
		"portals": map[string]bool{"staff": old.Portals.Staff, "guardian": old.Portals.Guardian},
		"popup":   true, "sound": false, "quiet": quiet, "kinds": map[string]bool{},
	})
	if err != nil {
		return err
	}
	stamp := time.Now().UTC().Format(time.RFC3339Nano)
	if _, err = tx.ExecContext(ctx, `INSERT INTO notification_policy_versions(version,from_seq,policy,created_at) SELECT ?,COALESCE(MAX(seq),0)+1,?,? FROM outbox`, version+1, string(policy), stamp); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `UPDATE settings SET value=?,version=?,updated_at=? WHERE key='notifications'`, string(policy), version+1, stamp)
	return err
}
