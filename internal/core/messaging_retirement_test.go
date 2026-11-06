package core

import "testing"

func TestRemovedMessagingHasNoApplicationOrScopeAuthority(t *testing.T) {
	if IsCurrentApplication("chat") {
		t.Fatal("removed application remains available")
	}
	if err := ValidateSystemRoleLevels("guardian", map[string]int{"guardian-chat": 1}); err == nil {
		t.Fatal("removed guardian feature can still be assigned")
	}
	for _, scope := range []string{"doctor/chat", "reception/chat", "administration/chat"} {
		if _, err := ScopeActor(Actor{Portal: "staff", Permissions: []string{"*"}}, scope); err == nil {
			t.Errorf("removed scope %s still authorizes requests", scope)
		}
	}
}
