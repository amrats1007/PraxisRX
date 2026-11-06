package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/notifications"
)

func TestNotificationSettingsDropRetiredRuleTargetsWithoutChangingHistory(t *testing.T) {
	a, _, _ := fileFixture(t)
	policy := notifications.DefaultPolicy()
	policy.Rules = []notifications.Rule{
		{ID: "old-transfer", Scope: "event", Target: "transfer.report", Recipient: "everyone"},
		{ID: "old-inventory", Scope: "category", Target: "inventory", Recipient: "everyone"},
		{ID: "current", Scope: "event", Target: "visit.room_entry", Recipient: "everyone"},
	}
	execFixture(t, a, "UPDATE notification_policy_versions SET policy=?", core.JSON(policy))
	data, err := a.notificationSettingsData(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	current := data["policy"].(notifications.Policy)
	if len(current.Rules) != 1 || current.Rules[0].ID != "current" {
		t.Fatalf("removed business rules still appear in current settings: %+v", current.Rules)
	}
	if err := notifications.Validate(current); err != nil {
		t.Fatalf("current policy cannot be saved after retirement: %v", err)
	}
	var raw string
	if err := a.Engine.DB.QueryRow("SELECT policy FROM notification_policy_versions ORDER BY version DESC LIMIT 1").Scan(&raw); err != nil || raw != core.JSON(policy) {
		t.Fatalf("reading current settings changed immutable policy history: %v", err)
	}
}
