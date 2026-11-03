package store

import (
	"context"
	"database/sql"
)

func applyChatUpgrade(ctx context.Context, tx *sql.Tx) error {
	for _, column := range []struct{ table, name, definition string }{
		{"chat_threads", "destination_kind", "TEXT NOT NULL DEFAULT 'private'"},
		{"chat_threads", "destination_role_id", "TEXT NOT NULL DEFAULT ''"},
		{"chat_threads", "destination_name_ar", "TEXT NOT NULL DEFAULT ''"},
		{"chat_threads", "destination_name_en", "TEXT NOT NULL DEFAULT ''"},
		{"messages", "sequence", "INTEGER NOT NULL DEFAULT 0"},
	} {
		var exists bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM pragma_table_info(?) WHERE name=?)`, column.table, column.name).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			if _, err := tx.ExecContext(ctx, "ALTER TABLE "+column.table+" ADD COLUMN "+column.name+" "+column.definition); err != nil {
				return err
			}
		}
	}
	if _, err := tx.ExecContext(ctx, `
 CREATE TABLE IF NOT EXISTS chat_reads(thread_id TEXT NOT NULL REFERENCES chat_threads(id),user_id TEXT NOT NULL REFERENCES users(id),last_read_sequence INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(thread_id,user_id));
 CREATE TABLE IF NOT EXISTS chat_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1),value INTEGER NOT NULL);
 INSERT OR IGNORE INTO chat_sequence(singleton,value) VALUES(1,0);
 UPDATE messages SET sequence=rowid WHERE sequence=0;
 UPDATE chat_sequence SET value=MAX(value,COALESCE((SELECT MAX(sequence) FROM messages),0)) WHERE singleton=1;
 CREATE UNIQUE INDEX IF NOT EXISTS messages_sequence_unique ON messages(sequence) WHERE sequence>0;
 CREATE INDEX IF NOT EXISTS messages_thread_sequence ON messages(thread_id,sequence DESC);
 CREATE INDEX IF NOT EXISTS chat_destination ON chat_threads(destination_kind,destination_role_id);
 CREATE TRIGGER IF NOT EXISTS messages_saved_sequence AFTER INSERT ON messages WHEN NEW.sequence=0 BEGIN
 UPDATE chat_sequence SET value=value+1 WHERE singleton=1;
 UPDATE messages SET sequence=(SELECT value FROM chat_sequence WHERE singleton=1) WHERE id=NEW.id;
 END;
 `); err != nil {
		return err
	}
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key='unified-chat-v1')`).Scan(&applied); err != nil || applied {
		return err
	}
	_, err := tx.ExecContext(ctx, `
 INSERT OR IGNORE INTO chat_reads(thread_id,user_id,last_read_sequence) SELECT m.thread_id,m.user_id,COALESCE((SELECT MAX(sequence) FROM messages WHERE thread_id=m.thread_id),0) FROM chat_members m;
 INSERT INTO data_migrations(key,applied_at) VALUES('unified-chat-v1',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
 `)
	return err
}
