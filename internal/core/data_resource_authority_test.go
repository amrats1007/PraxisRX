package core_test

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestManualChatLockRequiresMembershipForReadAndWrite(t *testing.T) {
	db := dataResourceFixture(t)
	for _, q := range []string{
		`DELETE FROM settings WHERE key='schedule'`,
		`UPDATE users SET permissions='["chat.use","chat.create"]' WHERE id='team-user'`,
		`INSERT INTO chat_threads(id,title,created_by,created_at) VALUES('private','Private','admin-user','now')`,
		`INSERT INTO chat_members(thread_id,user_id) VALUES('private','admin-user')`,
		`INSERT INTO messages(id,thread_id,actor_id,body,created_at) VALUES('message','private','admin-user','Private','now')`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	actor := core.Actor{ID: "team-user", Portal: "staff", Permissions: []string{"chat.use", "chat.create"}}
	e := core.New(db)
	for _, r := range []core.DataResource{{ApplicationID: "chat", Type: "thread", ID: "private"}, {ApplicationID: "chat", Type: "message", ID: "message"}} {
		if _, err := core.ReadDataLock(t.Context(), db, actor, r); err == nil {
			t.Fatalf("nonmember read lock %+v", r)
		}
		if _, err := e.SetDataLock(t.Context(), actor, "close-"+r.Type, r, 0, true); err == nil {
			t.Fatalf("nonmember froze chat %+v", r)
		}
	}
}
