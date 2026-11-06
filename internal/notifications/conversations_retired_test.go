package notifications

import "testing"

func TestConversationEventsAndCategoryAreUnavailable(t *testing.T) {
	if KnownCategory("chat") {
		t.Fatal("conversation category remains configurable")
	}
	for _, id := range []string{"chat.create", "chat.message", "chat.save_clinical"} {
		if KnownEvent(id) || EventFor(id).Category == "chat" {
			t.Fatalf("conversation event %s remains in notification catalog", id)
		}
		p := DefaultPolicy()
		p.Rules = []Rule{{ID: "retired", Scope: "event", Target: id, Recipient: "everyone"}}
		if Validate(p) == nil {
			t.Fatalf("conversation rule %s is accepted", id)
		}
	}
	if !KnownEvent("record.create") || !KnownCategory("clinical") {
		t.Fatal("ordinary clinical notifications were removed")
	}
}
