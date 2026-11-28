package store

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/notifications"
)

// This is an index of delivery/read state, never an authorization cache.
// Feed readers still project each candidate under the account's current access.
func applyNotificationUnread(ctx context.Context, tx *sql.Tx) error {
	if _, err := tx.ExecContext(ctx, `
 CREATE TABLE IF NOT EXISTS notification_unread(
 user_id TEXT NOT NULL,event_id TEXT NOT NULL,seq INTEGER NOT NULL,
 PRIMARY KEY(user_id,event_id),
 FOREIGN KEY(user_id,event_id) REFERENCES notification_decisions(user_id,event_id) ON DELETE CASCADE ON UPDATE CASCADE);
 CREATE INDEX IF NOT EXISTS notification_unread_feed ON notification_unread(user_id,seq DESC);
 CREATE TRIGGER IF NOT EXISTS notification_decision_unread_insert AFTER INSERT ON notification_decisions
 WHEN NEW.decision='delivered' AND NEW.bell=1 BEGIN
 INSERT OR IGNORE INTO notification_unread(user_id,event_id,seq)
 SELECT NEW.user_id,NEW.event_id,NEW.seq WHERE NOT EXISTS(SELECT 1 FROM notification_reads WHERE user_id=NEW.user_id AND event_id=NEW.event_id);
 END;
 CREATE TRIGGER IF NOT EXISTS notification_decision_unread_update AFTER UPDATE OF user_id,event_id,seq,bell,decision ON notification_decisions BEGIN
 DELETE FROM notification_unread WHERE (user_id=OLD.user_id AND event_id=OLD.event_id) OR (user_id=NEW.user_id AND event_id=NEW.event_id);
 INSERT OR IGNORE INTO notification_unread(user_id,event_id,seq)
 SELECT NEW.user_id,NEW.event_id,NEW.seq WHERE NEW.decision='delivered' AND NEW.bell=1 AND NOT EXISTS(SELECT 1 FROM notification_reads WHERE user_id=NEW.user_id AND event_id=NEW.event_id);
 END;
 CREATE TRIGGER IF NOT EXISTS notification_read_unread_insert AFTER INSERT ON notification_reads BEGIN
 DELETE FROM notification_unread WHERE user_id=NEW.user_id AND event_id=NEW.event_id;
 END;
 CREATE TRIGGER IF NOT EXISTS notification_read_unread_delete AFTER DELETE ON notification_reads BEGIN
 INSERT OR IGNORE INTO notification_unread(user_id,event_id,seq)
 SELECT user_id,event_id,seq FROM notification_decisions WHERE user_id=OLD.user_id AND event_id=OLD.event_id AND decision='delivered' AND bell=1;
 END;
 CREATE TRIGGER IF NOT EXISTS notification_read_unread_update AFTER UPDATE OF user_id,event_id ON notification_reads BEGIN
 DELETE FROM notification_unread WHERE user_id=NEW.user_id AND event_id=NEW.event_id;
 INSERT OR IGNORE INTO notification_unread(user_id,event_id,seq)
 SELECT user_id,event_id,seq FROM notification_decisions d WHERE d.user_id=OLD.user_id AND d.event_id=OLD.event_id AND d.decision='delivered' AND d.bell=1 AND NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.user_id=d.user_id AND r.event_id=d.event_id);
 END;
 `); err != nil {
		return err
	}
	if err := applyNotificationUnreadScopes(ctx, tx); err != nil {
		return err
	}
	const projectionMarker = "notification-unread-fallback-v3"
	var projectionApplied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, projectionMarker).Scan(&projectionApplied); err != nil {
		return err
	}
	if !projectionApplied {
		// Keep an existing installation's derived index in sync with the current
		// fallback predicate, including removal of retired source actions.
		if _, err := tx.ExecContext(ctx, `DROP INDEX IF EXISTS notification_unread_fallback`); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `CREATE INDEX IF NOT EXISTS notification_unread_fallback ON notification_unread(user_id,seq DESC) WHERE `+notifications.UnscopedUnreadPredicate); err != nil {
		return err
	}
	if !projectionApplied {
		if _, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, projectionMarker); err != nil {
			return err
		}
	}
	if err := applyNotificationAccountStart(ctx, tx); err != nil {
		return err
	}
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key='notification-unread-index-v1')`).Scan(&applied); err != nil || applied {
		return err
	}
	_, err := tx.ExecContext(ctx, `
 INSERT OR IGNORE INTO notification_unread(user_id,event_id,seq)
 SELECT d.user_id,d.event_id,d.seq FROM notification_decisions d WHERE d.decision='delivered' AND d.bell=1 AND NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.user_id=d.user_id AND r.event_id=d.event_id);
 INSERT INTO data_migrations(key,applied_at) VALUES('notification-unread-index-v1',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
 `)
	return err
}

// Accounts created after notification history began used to replay events from
// before they existed. Remove those deliveries once; new cursors start at creation.
func applyNotificationAccountStart(ctx context.Context, tx *sql.Tx) error {
	const marker = "notification-account-start-v1"
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, marker).Scan(&applied); err != nil || applied {
		return err
	}
	predates := `SELECT d.user_id,d.event_id FROM notification_decisions d JOIN outbox o ON o.id=d.event_id JOIN users u ON u.id=d.user_id WHERE julianday(o.created_at)<julianday(u.created_at)`
	if _, err := tx.ExecContext(ctx, `DELETE FROM notification_unread WHERE (user_id,event_id) IN (`+predates+`)`); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM notification_decisions WHERE (user_id,event_id) IN (`+predates+`)`); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}

// Command scopes and event identity are immutable authorization inputs, not
// recipient grants. Keep them beside the small unread set so exact badge counts
// need no joins through years of outbox/command history. Source-table triggers
// also keep maintenance, migrations and legacy insertion order consistent.
func applyNotificationUnreadScopes(ctx context.Context, tx *sql.Tx) error {
	const marker = "notification-unread-scopes-v1"
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, marker).Scan(&applied); err != nil || applied {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
 ALTER TABLE notification_unread ADD COLUMN event_action TEXT NOT NULL DEFAULT '';
 ALTER TABLE notification_unread ADD COLUMN application_scopes TEXT;
 CREATE INDEX notification_unread_scopes ON notification_unread(user_id,application_scopes,event_action);
 CREATE INDEX notification_unread_event ON notification_unread(event_id);
 CREATE INDEX IF NOT EXISTS outbox_command_lookup ON outbox(actor_id,action,resource,created_at,id);
 `); err != nil {
		return err
	}
	refresh := `UPDATE notification_unread SET event_action=COALESCE((SELECT o.action FROM outbox o WHERE o.id=notification_unread.event_id),''),application_scopes=(SELECT ca.applications FROM outbox o JOIN commands c ON c.actor_id=o.actor_id AND c.action=o.action AND c.resource=o.resource AND c.created_at=o.created_at JOIN command_applications ca ON ca.actor_id=c.actor_id AND ca.command_key=c.command_key WHERE o.id=notification_unread.event_id LIMIT 1)`
	for _, definition := range []string{
		`CREATE TRIGGER notification_unread_scope_insert AFTER INSERT ON notification_unread BEGIN ` + refresh + ` WHERE user_id=NEW.user_id AND event_id=NEW.event_id; END`,
		`CREATE TRIGGER notification_unread_source_insert AFTER INSERT ON outbox BEGIN ` + refresh + ` WHERE event_id=NEW.id; END`,
		`CREATE TRIGGER notification_unread_source_update AFTER UPDATE OF id,actor_id,action,resource,created_at ON outbox BEGIN ` + refresh + ` WHERE event_id IN(OLD.id,NEW.id); END`,
		`CREATE TRIGGER notification_unread_source_delete AFTER DELETE ON outbox BEGIN UPDATE notification_unread SET event_action='',application_scopes=NULL WHERE event_id=OLD.id; END`,
	} {
		if _, err := tx.ExecContext(ctx, definition); err != nil {
			return err
		}
	}
	commandEvents := func(ref string) string {
		return `SELECT o.id FROM commands c CROSS JOIN outbox o ON o.actor_id=c.actor_id AND o.action=c.action AND o.resource=c.resource AND o.created_at=c.created_at WHERE c.actor_id=` + ref + `.actor_id AND c.command_key=` + ref + `.command_key`
	}
	for _, change := range []struct{ name, event, refs string }{
		{"insert", "INSERT", commandEvents("NEW")},
		{"update", "UPDATE", commandEvents("OLD") + ` UNION ` + commandEvents("NEW")},
		{"delete", "DELETE", commandEvents("OLD")},
	} {
		if _, err := tx.ExecContext(ctx, `CREATE TRIGGER notification_unread_command_`+change.name+` AFTER `+change.event+` ON command_applications BEGIN `+refresh+` WHERE event_id IN (`+change.refs+`); END`); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, refresh); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
