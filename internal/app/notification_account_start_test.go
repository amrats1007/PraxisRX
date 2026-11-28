package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestNewAccountReceivesNoNotificationsFromBeforeItExisted(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('before-account','admin','holiday.calendar.changed','availability','2026-01-01T00:00:00Z')`)
	fileActor(t, a, "new-guardian", "guardian", []string{})
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES('after-account','admin','holiday.calendar.changed','availability',?)`, core.Time(a.Engine.Now().AddDate(1, 0, 0)))
	if _, err := a.processNotifications(t.Context(), core.Actor{ID: "new-guardian", Portal: "guardian"}); err != nil {
		t.Fatal(err)
	}
	var before, after int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM notification_decisions WHERE user_id='new-guardian' AND event_id='before-account'`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM notification_decisions WHERE user_id='new-guardian' AND event_id='after-account'`).Scan(&after); err != nil {
		t.Fatal(err)
	}
	if before != 0 || after != 1 {
		t.Fatalf("decisions before=%d after=%d", before, after)
	}
}
