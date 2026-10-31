package core_test

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestMessagingIsAvailableWithoutRoleGrants(t *testing.T) {
	for _, portal := range []string{"staff", "guardian"} {
		a := core.Actor{ID: "member", Portal: portal, ApplicationLevels: map[string]int{}, Permissions: []string{}}
		if !a.Can("chat.use") || !a.Can("chat.create") {
			t.Fatalf("%s messaging requires a role grant", portal)
		}
		if err := core.RequireApplicationLevel(a, "chat", 2); err != nil {
			t.Fatalf("%s messaging admission: %v", portal, err)
		}
		if a.Can("clinical.create") || a.Can("users.manage") {
			t.Fatal("messaging granted unrelated authority")
		}
		a.Restricted = true
		if a.Can("chat.use") || a.Can("chat.create") {
			t.Fatal("restricted account admitted")
		}
	}
	if (core.Actor{Portal: "staff"}).Can("chat.use") {
		t.Fatal("anonymous actor admitted")
	}
}

func TestMessagingContextUsesClinicalPermissionsInsteadOfRetiredChatMatrix(t *testing.T) {
	a := core.Actor{ID: "worker", Portal: "staff", ApplicationLevels: map[string]int{"clinical": 5}, ApplicationScopesConfigured: true, ApplicationScopes: map[string]map[string]int{
		"doctor/clinical": {"patients": 1, "clinical": 1},
		"doctor/chat":     {"patients": 5, "clinical": 5, "chat": 0},
	}}
	projected, err := core.ScopeActor(a, "doctor/chat")
	if err != nil {
		t.Fatal(err)
	}
	if projected.ApplicationLevels["clinical"] != 1 || projected.ApplicationLevels["patients"] != 1 {
		t.Fatalf("retired chat matrix is still authoritative: %+v", projected.ApplicationLevels)
	}
	if !projected.Can("chat.create") || projected.Can("clinical.create") {
		t.Fatal("messaging or clinical authority incorrect")
	}
}

func TestMessagingDoesNotGrantLegacyConversationManagement(t *testing.T) {
	a := core.Actor{ID: "member", Portal: "staff"}
	if core.ApplicationLevel(a, "chat") != 2 {
		t.Fatal("intrinsic messaging exceeded basic access")
	}
	if err := core.RequireApplicationLevel(a, "chat", 3); err == nil {
		t.Fatal("intrinsic messaging granted conversation closing authority")
	}
}
