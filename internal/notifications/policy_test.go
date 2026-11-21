package notifications

import (
	"strings"
	"testing"
	"time"
)

func boolp(v bool) *bool { return &v }
func TestSpecificityAndHardLimits(t *testing.T) {
	p := DefaultPolicy()
	p.Defaults.Popup = true
	p.Rules = []Rule{{ID: "account", Scope: "all", Recipient: "account", RecipientID: "u", Bell: boolp(true)}, {ID: "event", Scope: "event", Target: "record.update", Recipient: "everyone", Bell: boolp(false)}, {ID: "role", Scope: "category", Target: "clinical", Recipient: "workspaceRole", RecipientID: "doctor", Bell: boolp(false)}}
	if err := Validate(p); err != nil {
		t.Fatal(err)
	}
	r := Evaluate(p, "record.update", Recipient{ID: "u", Portal: "staff", WorkspaceRole: "doctor"}, false, time.Now())
	if !r.Delivery.Bell {
		t.Fatal("account must override event and role independent of array order")
	}
	p.Enabled = false
	if Evaluate(p, "record.update", Recipient{ID: "u", Portal: "staff"}, false, time.Now()).Delivery.Any() {
		t.Fatal("master off must be a hard limit")
	}
}
func TestStrictPolicySelectors(t *testing.T) {
	for _, rules := range [][]Rule{
		{{ID: "x", Scope: "event", Target: "made.up", Recipient: "everyone"}},
		{{ID: "x", Scope: "all", Target: "clinical", Recipient: "everyone"}},
		{{ID: "x", Scope: "all", Recipient: "workspaceRole", RecipientID: "owner"}},
		{{ID: "x", Scope: "all", Recipient: "everyone"}, {ID: "y", Scope: "all", Recipient: "everyone"}},
	} {
		p := DefaultPolicy()
		p.Rules = rules
		if Validate(p) == nil {
			t.Fatalf("accepted invalid rules %+v", rules)
		}
	}
}
func TestOvernightQuietAndMute(t *testing.T) {
	p := DefaultPolicy()
	p.Defaults.Popup = true
	p.Defaults.Sound = true
	p.Quiet.Enabled = true
	loc, _ := time.LoadLocation("Africa/Cairo")
	for _, hour := range []int{23, 7} {
		r := Evaluate(p, "record.update", Recipient{Portal: "staff"}, false, time.Date(2026, 10, 23, hour, 0, 0, 0, loc))
		if !r.Delivery.Bell || r.Delivery.Popup || r.Delivery.Sound {
			t.Fatal("overnight quiet must preserve bell only", r)
		}
	}
	p.Mute.Until = "2026-10-24T12:00:00Z"
	p.Mute.AllChannels = true
	if Evaluate(p, "record.update", Recipient{Portal: "staff"}, false, time.Date(2026, 10, 23, 12, 0, 0, 0, time.UTC)).Delivery.Any() {
		t.Fatal("all-channel mute")
	}
}

func TestOwnOperationsAndAccessRoleOverride(t *testing.T) {
	p := DefaultPolicy()
	p.Defaults.IncludeOwn = false
	u := Recipient{ID: "u", Portal: "staff", WorkspaceRole: "doctor", AccessRoleID: "clinic-role"}
	if Evaluate(p, "record.update", u, true, time.Now()).Delivery.Any() {
		t.Fatal("own operation was delivered despite exclusion")
	}
	p.Rules = []Rule{{ID: "role", Scope: "all", Recipient: "accessRole", RecipientID: "clinic-role", IncludeOwn: boolp(true), Bell: boolp(false), Sound: boolp(true)}}
	r := Evaluate(p, "record.update", u, true, time.Now())
	if r.Delivery.Bell || !r.Delivery.Sound || r.Delivery.Popup {
		t.Fatal("access role independent sound-only override was not applied", r)
	}
}

func TestProjectionLabelsAreNotEditableSources(t *testing.T) {
	for _, id := range []string{"record.visibility.changed", "test.visibility.changed", "external.visibility.changed", "reception.queue.changed", "reception.followups.changed", "registration.sources.changed", "booking_request.changed", "other.update"} {
		if KnownEvent(id) {
			t.Fatalf("projected-only action exposed as editable source: %s", id)
		}
		if EventFor(id).TitleEn == "Other update" && id != "other.update" {
			t.Fatalf("projection label was lost: %s", id)
		}
		p := DefaultPolicy()
		p.Rules = []Rule{{ID: "projected", Scope: "event", Target: id, Recipient: "everyone"}}
		if Validate(p) == nil {
			t.Fatalf("projected-only rule accepted: %s", id)
		}
	}
	p := DefaultPolicy()
	p.Defaults.Sound = true
	p.Rules = []Rule{{ID: "opaque-rule-id", Scope: "event", Target: "record.restrict", Recipient: "account", RecipientID: "opaque-account-id", Bell: boolp(false)}}
	r := Evaluate(p, "record.restrict", Recipient{ID: "opaque-account-id", Portal: "guardian"}, false, time.Now())
	if strings.Contains(r.ReasonEn, "opaque") || strings.Contains(r.ReasonAr, "opaque") || !strings.Contains(r.ReasonEn, "Record Visibility Updated") {
		t.Fatal("rule explanation must use safe human-readable labels", r)
	}
}
