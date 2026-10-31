package notifications

import "testing"

func TestRetiredBusinessEventsAreNotNotificationRuleTargets(t *testing.T) {
	for _, event := range []string{"stock.receive", "stock.product.create", "transfer.report", "transfer.verify", "vaccine.administer"} {
		if KnownEvent(event) {
			t.Errorf("retired event %s can still trigger a configurable rule", event)
		}
	}
	if KnownCategory("inventory") {
		t.Fatal("removed inventory category can still be configured")
	}
}
