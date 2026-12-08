package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestNewAccountReceivesNoNotificationsFromBeforeItExisted(t *testing.T) {
	a := testApp(t)
	outboxEvent(t, a, "before-account", "guardian", "test.guardian_submit", "order", "2026-01-01T00:00:00Z")
	fileActor(t, a, "new-reader", "staff", []string{"clinical.read"})
	outboxEvent(t, a, "after-account", "guardian", "test.guardian_submit", "order", core.Time(a.Engine.Now().AddDate(1, 0, 0)))
	if _, err := a.processNotifications(t.Context(), core.Actor{ID: "new-reader", Portal: "staff", Permissions: []string{"clinical.read"}}); err != nil {
		t.Fatal(err)
	}
	var before, after int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM notification_decisions WHERE user_id='new-reader' AND event_id='before-account'`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM notification_decisions WHERE user_id='new-reader' AND event_id='after-account'`).Scan(&after); err != nil {
		t.Fatal(err)
	}
	if before != 0 || after != 1 {
		t.Fatalf("decisions before=%d after=%d", before, after)
	}
}
