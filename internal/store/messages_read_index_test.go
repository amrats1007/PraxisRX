package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestMessageReadIndexesUpgradeExistingRows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "messages.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = legacy.Exec(Schema + `
 INSERT INTO users(id,portal,username,name,name_en,phone,password_hash,created_at) VALUES
  ('g','guardian','g','حسام','Family Name','123456','x','old'),
  ('s','staff','s','Doctor','','','x','old');
 INSERT INTO patients(id,name,created_at) VALUES('p','طفل قديم','old');
 INSERT INTO family_conversations(id,guardian_id,last_seq,last_message_at,created_at) VALUES('c','g',5,'old','old');
 INSERT INTO family_conversation_messages(id,conversation_id,seq,author_id,author_portal,body,created_at) VALUES
  ('m1','c',1,'g','guardian','original message','old'),
  ('m3','c',3,'g','guardian','another message','old'),
  ('m5','c',5,'s','staff','reply','old');
 INSERT INTO family_conversation_reads(conversation_id,user_id,seq,read_at) VALUES('c','s',1,'old');`)
	legacy.Close()
	if err != nil {
		t.Fatal(err)
	}

	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	assertSeq := func(want int) {
		t.Helper()
		var seq int
		if err := db.QueryRow(`SELECT last_guardian_seq FROM family_conversations WHERE id='c'`).Scan(&seq); err != nil || seq != want {
			t.Fatalf("last guardian sequence %d, want %d: %v", seq, want, err)
		}
	}
	assertMatches := func(source, id, trigram string, want int) {
		t.Helper()
		var matches int
		err := db.QueryRow(`SELECT COUNT(*) FROM family_message_search_fts f JOIN family_message_search_sources s ON s.id=f.rowid
 WHERE family_message_search_fts MATCH ? AND s.source=? AND s.source_id=?`, trigram, source, id).Scan(&matches)
		if err != nil || matches != want {
			t.Fatalf("matches for %s/%s %s: %d, want %d: %v", source, id, trigram, matches, want, err)
		}
	}
	exec := func(q string) {
		t.Helper()
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}

	assertSeq(3)
	assertMatches("user", "g", `"حسا"`, 1)
	assertMatches("user", "g", `"fAM"`, 1)
	assertMatches("user", "g", `"234"`, 1)
	assertMatches("patient", "p", `"قدي"`, 1)
	var body string
	var read int
	if err = db.QueryRow(`SELECT m.body,r.seq FROM family_conversation_messages m JOIN family_conversation_reads r ON r.conversation_id=m.conversation_id WHERE m.id='m1'`).Scan(&body, &read); err != nil || body != "original message" || read != 1 {
		t.Fatalf("legacy message and read position: %q/%d, %v", body, read, err)
	}

	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(`UPDATE family_conversation_messages SET author_portal='staff' WHERE id='m3'; UPDATE users SET name='جديد' WHERE id='g'`); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	assertSeq(3)
	assertMatches("user", "g", `"حسا"`, 1)
	assertMatches("user", "g", `"جدي"`, 0)

	exec(`UPDATE family_conversation_messages SET author_portal='staff' WHERE id='m3'; UPDATE users SET name='جديد' WHERE id='g'; DELETE FROM patients WHERE id='p'`)
	assertSeq(1)
	assertMatches("user", "g", `"حسا"`, 0)
	assertMatches("user", "g", `"جدي"`, 1)
	assertMatches("patient", "p", `"قدي"`, 0)
	exec(`DELETE FROM family_conversation_messages WHERE id='m1'`)
	assertSeq(0)

	backup := filepath.Join(t.TempDir(), "backup.db")
	if _, err = db.Exec(`VACUUM INTO ?`, backup); err != nil {
		t.Fatal(err)
	}
	db.Close()
	snapshot, err := Open(t.Context(), backup)
	if err != nil {
		t.Fatal(err)
	}
	defer snapshot.Close()
	db = snapshot
	assertSeq(0)
	assertMatches("user", "g", `"جدي"`, 1)
	assertMatches("user", "g", `"حسا"`, 0)
}
