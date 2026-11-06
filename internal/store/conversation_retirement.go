package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
)

const conversationRetirementMigration = "conversations-feature-retired-v1"

// Retire the old feature in Open's transaction. Clinical records copied from a
// conversation remain ordinary records, including their historical provenance.
func applyConversationRetirement(ctx context.Context, tx *sql.Tx) error {
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, conversationRetirementMigration).Scan(&applied); err != nil || applied {
		return err
	}
	var hasThread bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM pragma_table_info('attachments') WHERE name='thread_id')`).Scan(&hasThread); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE retired_conversation_attachments(id TEXT PRIMARY KEY,blob_key TEXT NOT NULL)`); err != nil {
		return err
	}
	defer tx.ExecContext(ctx, `DROP TABLE IF EXISTS temp.retired_conversation_attachments`)
	if hasThread {
		// A patient anchor alone does not make a conversation attachment clinical.
		// Retain files referenced by any ordinary result, record or payment proof.
		if _, err := tx.ExecContext(ctx, `INSERT INTO retired_conversation_attachments(id,blob_key)
SELECT a.id,a.blob_key FROM attachments a WHERE COALESCE(a.thread_id,'')<>'' AND COALESCE(a.record_id,'')='' AND COALESCE(a.test_order_id,'')=''
AND NOT EXISTS(SELECT 1 FROM external_result_files f WHERE f.attachment_id=a.id)
AND NOT EXISTS(SELECT 1 FROM payment_reports p WHERE p.proof_id=a.id)`); err != nil {
			return err
		}
		var hasFiles bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM retired_conversation_attachments)`).Scan(&hasFiles); err != nil {
			return err
		}
		if hasFiles {
			// The app consumes this durable queue after Vault is available. Never
			// delete a deduplicated blob still used by another product document.
			if _, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS pending_blob_deletions(blob_key TEXT PRIMARY KEY);
INSERT OR IGNORE INTO pending_blob_deletions(blob_key) SELECT r.blob_key FROM retired_conversation_attachments r
WHERE NOT EXISTS(SELECT 1 FROM attachments a WHERE a.blob_key=r.blob_key AND a.id NOT IN (SELECT id FROM retired_conversation_attachments))
AND NOT EXISTS(SELECT 1 FROM print_artifacts p WHERE p.blob_key=r.blob_key)
AND NOT EXISTS(SELECT 1 FROM public_assets p WHERE p.blob_key=r.blob_key)
AND NOT EXISTS(SELECT 1 FROM print_paper_assets p WHERE p.blob_key=r.blob_key)`); err != nil {
				return err
			}
		}
	}
	if err := retireConversationReceipts(ctx, tx); err != nil {
		return err
	}
	if hasThread {
		// DROP COLUMN preserves the attachment table identity and the incoming
		// external_result_files foreign key, with foreign_keys enabled throughout.
		if _, err := tx.ExecContext(ctx, `DELETE FROM attachments WHERE id IN (SELECT id FROM retired_conversation_attachments); ALTER TABLE attachments DROP COLUMN thread_id`); err != nil {
			return fmt.Errorf("retire conversation attachments: %w", err)
		}
	}
	for _, statement := range []string{
		`DROP TABLE IF EXISTS chat_reads`, `DROP TABLE IF EXISTS messages`, `DROP TABLE IF EXISTS chat_members`, `DROP TABLE IF EXISTS chat_threads`, `DROP TABLE IF EXISTS chat_sequence`,
		`DELETE FROM application_access WHERE application_id IN ('chat','guardian-chat')`,
		`DELETE FROM access_role_grants WHERE application_id IN ('chat','guardian-chat')`,
		`DELETE FROM account_application_overrides WHERE application_id IN ('chat','guardian-chat')`,
		`DELETE FROM system_role_grants WHERE application_id IN ('chat','guardian-chat')`,
		`DELETE FROM system_role_scope_grants WHERE application_id IN ('chat','guardian-chat') OR scope_id IN ('doctor/chat','reception/chat','administration/chat')`,
		`DELETE FROM custom_system_role_grants WHERE application_id IN ('chat','guardian-chat')`,
		`DELETE FROM custom_system_role_scope_grants WHERE application_id IN ('chat','guardian-chat') OR scope_id IN ('doctor/chat','reception/chat','administration/chat')`,
		`DELETE FROM data_locks WHERE application_id IN ('chat','guardian-chat')`,
		`DELETE FROM data_migrations WHERE key IN ('unified-chat-v1','notification-unread-chat-projection-v1')`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return fmt.Errorf("retire conversations: %w", err)
		}
	}
	if err := retireConversationGrants(ctx, tx); err != nil {
		return err
	}
	if err := retireConversationPolicy(ctx, tx); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, conversationRetirementMigration)
	return err
}

func retireConversationReceipts(ctx context.Context, tx *sql.Tx) error {
	// Command responses can contain message text or retired file IDs. The audit
	// table carries only generic action metadata and intentionally stays intact.
	// Pair uploads before deleting any receipts: an ordinary upload can share a
	// patient and timestamp with a retired upload. Historical event projection
	// paired their command rowid and outbox seq ordinals within that identity.
	if _, err := tx.ExecContext(ctx, `CREATE TEMP TABLE retired_conversation_commands(actor_id TEXT NOT NULL,command_key TEXT NOT NULL,PRIMARY KEY(actor_id,command_key));
INSERT INTO retired_conversation_commands SELECT actor_id,command_key FROM commands c WHERE c.action LIKE 'chat.%' OR (c.action='attachment.upload' AND (
c.resource IN (SELECT id FROM retired_conversation_attachments)
OR CASE WHEN json_valid(c.response) THEN COALESCE(json_extract(c.response,'$.id'),json_extract(c.response,'$.attachmentId'),'') IN (SELECT id FROM retired_conversation_attachments) ELSE 0 END));
CREATE TEMP TABLE retired_conversation_events(id TEXT PRIMARY KEY);
INSERT INTO retired_conversation_events SELECT id FROM outbox WHERE action LIKE 'chat.%';
WITH upload_receipts AS (
 SELECT actor_id,command_key,resource,created_at,ROW_NUMBER() OVER (PARTITION BY actor_id,resource,created_at ORDER BY rowid) AS ordinal
 FROM commands WHERE action='attachment.upload'
), upload_events AS (
 SELECT id,actor_id,resource,created_at,ROW_NUMBER() OVER (PARTITION BY actor_id,resource,created_at ORDER BY seq) AS ordinal
 FROM outbox WHERE action='attachment.upload'
)
INSERT INTO retired_conversation_events SELECT o.id FROM upload_events o
JOIN upload_receipts c ON c.actor_id=o.actor_id AND c.resource=o.resource AND c.created_at=o.created_at AND c.ordinal=o.ordinal
JOIN retired_conversation_commands r ON r.actor_id=c.actor_id AND r.command_key=c.command_key;
INSERT OR IGNORE INTO retired_conversation_events SELECT event_id FROM notification_unread WHERE event_action LIKE 'chat.%';
DELETE FROM notification_decisions WHERE event_id IN (SELECT id FROM retired_conversation_events);
DELETE FROM notification_reads WHERE event_id IN (SELECT id FROM retired_conversation_events);
DELETE FROM notification_unread WHERE event_id IN (SELECT id FROM retired_conversation_events);
DELETE FROM outbox WHERE id IN (SELECT id FROM retired_conversation_events);`); err != nil {
		return err
	}
	defer tx.ExecContext(ctx, `DROP TABLE IF EXISTS temp.retired_conversation_commands; DROP TABLE IF EXISTS temp.retired_conversation_events`)
	for _, table := range []string{"command_permissions", "command_applications", "command_access", "commands"} {
		if _, err := tx.ExecContext(ctx, `DELETE FROM `+table+` WHERE (actor_id,command_key) IN (SELECT actor_id,command_key FROM retired_conversation_commands)`); err != nil {
			return err
		}
	}
	for _, item := range []struct {
		table, column string
		filter        func(string) (string, bool, error)
	}{
		{"command_applications", "applications", withoutConversationApplications},
		{"command_permissions", "requirements", withoutConversationPermissions},
		{"command_access", "levels", withoutConversationLevels},
		{"command_access", "resources", withoutConversationResources},
	} {
		if err := retireTaskCommandMetadata(ctx, tx, item.table, item.column, item.filter); err != nil {
			return err
		}
	}
	return nil
}

func withoutConversationPermissions(raw string) (string, bool, error) {
	return filterTaskMetadata(raw, func(clause string) (string, bool) {
		permissions := []string{}
		for _, permission := range strings.Split(clause, "|") {
			if !strings.HasPrefix(permission, "chat.") && !strings.HasPrefix(permission, "applications.chat.") {
				permissions = append(permissions, permission)
			}
		}
		return strings.Join(permissions, "|"), len(permissions) > 0
	})
}

func withoutConversationApplications(raw string) (string, bool, error) {
	return filterTaskMetadata(raw, func(application string) (string, bool) { return application, application != "chat" })
}

func withoutConversationLevels(raw string) (string, bool, error) {
	var previous map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &previous); err != nil {
		return "", false, err
	}
	if _, exists := previous["chat"]; !exists {
		return raw, false, nil
	}
	delete(previous, "chat")
	encoded, err := json.Marshal(previous)
	return string(encoded), true, err
}

func withoutConversationResources(raw string) (string, bool, error) {
	var previous []map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &previous); err != nil {
		return "", false, err
	}
	next := []map[string]json.RawMessage{}
	for _, resource := range previous {
		var application string
		if err := json.Unmarshal(resource["applicationId"], &application); err != nil {
			return "", false, err
		}
		if application != "chat" {
			next = append(next, resource)
		}
	}
	if len(next) == len(previous) {
		return raw, false, nil
	}
	encoded, err := json.Marshal(next)
	return string(encoded), true, err
}

func retireConversationGrants(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, `SELECT id,permissions FROM users`)
	if err != nil {
		return err
	}
	type update struct{ id, permissions string }
	updates := []update{}
	for rows.Next() {
		var id, raw string
		if err := rows.Scan(&id, &raw); err != nil {
			rows.Close()
			return err
		}
		permissions, changed, err := withoutConversationPermissions(raw)
		if err != nil {
			rows.Close()
			return err
		}
		if changed {
			updates = append(updates, update{id, permissions})
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, item := range updates {
		if _, err := tx.ExecContext(ctx, `UPDATE users SET permissions=? WHERE id=?`, item.permissions, item.id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, item.id); err != nil {
			return err
		}
	}
	return nil
}

func retireConversationPolicy(ctx context.Context, tx *sql.Tx) error {
	var raw string
	err := tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='notifications'`).Scan(&raw)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	var policy map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &policy); err != nil {
		return err
	}
	var rules []map[string]json.RawMessage
	if len(policy["rules"]) == 0 {
		return nil
	}
	if err := json.Unmarshal(policy["rules"], &rules); err != nil {
		return err
	}
	next := []map[string]json.RawMessage{}
	for _, rule := range rules {
		var scope, target string
		if err := json.Unmarshal(rule["scope"], &scope); err != nil {
			return err
		}
		if len(rule["target"]) > 0 {
			if err := json.Unmarshal(rule["target"], &target); err != nil {
				return err
			}
		}
		if scope == "category" && target == "chat" || scope == "event" && strings.HasPrefix(target, "chat.") {
			continue
		}
		next = append(next, rule)
	}
	if len(next) == len(rules) {
		return nil
	}
	policy["rules"], err = json.Marshal(next)
	if err != nil {
		return err
	}
	encoded, err := json.Marshal(policy)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `UPDATE settings SET value=? WHERE key='notifications'`, string(encoded))
	return err
}
