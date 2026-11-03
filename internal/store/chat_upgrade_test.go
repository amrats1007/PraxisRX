package store

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestChatUpgradeKeepsLegacyPrivateAndSeedsReadOnce(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "chat.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	legacySchema := strings.Replace(Schema, ", destination_kind TEXT NOT NULL DEFAULT 'private', destination_role_id TEXT NOT NULL DEFAULT '', destination_name_ar TEXT NOT NULL DEFAULT '', destination_name_en TEXT NOT NULL DEFAULT ''", "", 1)
	legacySchema = strings.Replace(legacySchema, ", sequence INTEGER NOT NULL DEFAULT 0", "", 1)
	if _, err = db.Exec(legacySchema); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`DELETE FROM data_migrations WHERE key='unified-chat-v1'; INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('a','staff','a','A','x','now'),('b','staff','b','B','x','now'); INSERT INTO chat_threads(id,title,created_by,created_at) VALUES('legacy','Kept','a','now'); INSERT INTO chat_members(thread_id,user_id) VALUES('legacy','a'),('legacy','b'); INSERT INTO messages(id,thread_id,actor_id,body,created_at) VALUES('z','legacy','b','First','same'),('a','legacy','b','Second','same');`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	var kind string
	var first, second, read int64
	if err = db.QueryRow(`SELECT destination_kind FROM chat_threads WHERE id='legacy'`).Scan(&kind); err != nil {
		t.Fatal(err)
	}
	if kind != "private" {
		t.Fatal("legacy audience expanded", kind)
	}
	if err = db.QueryRow(`SELECT sequence FROM messages WHERE id='z'`).Scan(&first); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(`SELECT sequence FROM messages WHERE id='a'`).Scan(&second); err != nil {
		t.Fatal(err)
	}
	if second <= first {
		t.Fatal("same timestamp save order", first, second)
	}
	if err = db.QueryRow(`SELECT last_read_sequence FROM chat_reads WHERE thread_id='legacy' AND user_id='a'`).Scan(&read); err != nil || read != second {
		t.Fatal("old read not seeded", read, second, err)
	}
	if _, err = db.Exec(`INSERT INTO messages(id,thread_id,actor_id,body,created_at) VALUES('later','legacy','b','Later','same')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow(`SELECT last_read_sequence FROM chat_reads WHERE thread_id='legacy' AND user_id='a'`).Scan(&read); err != nil || read != second {
		t.Fatal("reopen cleared new unread", read, second, err)
	}
}
