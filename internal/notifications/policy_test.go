package notifications

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func kind(t *testing.T, id string) Kind {
	t.Helper()
	k, ok := KindByID(id)
	if !ok {
		t.Fatal("unknown kind", id)
	}
	return k
}

func TestDefaultPolicyTurnsEveryCuratedKindOn(t *testing.T) {
	p := DefaultPolicy()
	if err := Validate(p); err != nil {
		t.Fatal(err)
	}
	for _, k := range Kinds() {
		d := Evaluate(p, k, time.Now())
		if !d.Bell || !d.Popup || !d.Sound {
			t.Fatalf("%s default delivery %+v", k.ID, d)
		}
	}
}

func TestTurnedOffMeansNoDeliveryAtAll(t *testing.T) {
	booking := kind(t, "staff.booking_requests")
	for name, change := range map[string]func(*Policy){
		"master":   func(p *Policy) { p.Enabled = false },
		"portal":   func(p *Policy) { p.Portals.Staff = false },
		"kind":     func(p *Policy) { p.Kinds[booking.ID] = false },
		"schema 1": func(p *Policy) { p.Schema = 0 },
	} {
		p := DefaultPolicy()
		change(&p)
		if d := Evaluate(p, booking, time.Now()); d.Any() || d.Quiet {
			t.Fatalf("%s off still delivers %+v", name, d)
		}
	}
	p := DefaultPolicy()
	p.Portals.Staff = false
	if !Evaluate(p, kind(t, "guardian.messages"), time.Now()).Bell {
		t.Fatal("turning staff off must not silence guardians")
	}
}

func TestMissingKindUsesItsDefault(t *testing.T) {
	p := DefaultPolicy()
	delete(p.Kinds, "guardian.results")
	if !Evaluate(p, kind(t, "guardian.results"), time.Now()).Bell {
		t.Fatal("a kind added after the policy was saved starts at its default")
	}
	if len(Normalize(p).Kinds) != len(Kinds()) {
		t.Fatal("normalize lists every kind")
	}
}

func TestOvernightQuietHoursKeepTheBellOnly(t *testing.T) {
	p := DefaultPolicy()
	p.Sound = true
	p.Quiet = Quiet{Enabled: true, Start: "22:00", End: "08:00"}
	loc, _ := time.LoadLocation("Africa/Cairo")
	for _, hour := range []int{23, 7} {
		d := Evaluate(p, kind(t, "guardian.messages"), time.Date(2026, 10, 23, hour, 0, 0, 0, loc))
		if !d.Bell || d.Popup || d.Sound || !d.Quiet {
			t.Fatal("overnight quiet must keep the bell only", d)
		}
	}
	if d := Evaluate(p, kind(t, "guardian.messages"), time.Date(2026, 10, 23, 12, 0, 0, 0, loc)); !d.Popup || !d.Sound || d.Quiet {
		t.Fatal("daytime delivery", d)
	}
}

func TestValidateNamesQuietHoursAndRejectsOtherShapes(t *testing.T) {
	p := DefaultPolicy()
	p.Quiet = Quiet{Enabled: true, Start: "09:00", End: "09:00"}
	if !errors.Is(Validate(p), ErrQuietHours) {
		t.Fatal("equal quiet hours must be named")
	}
	for name, change := range map[string]func(*Policy){
		"schema":  func(p *Policy) { p.Schema = 1 },
		"clock":   func(p *Policy) { p.Quiet.Start = "9:00" },
		"unknown": func(p *Policy) { p.Kinds["backup.snapshot"] = true },
	} {
		p := DefaultPolicy()
		change(&p)
		if Validate(p) == nil || errors.Is(Validate(p), ErrQuietHours) {
			t.Fatal("accepted invalid policy:", name)
		}
	}
}

func TestOldRuleBasedPoliciesStillDecode(t *testing.T) {
	var p Policy
	raw := `{"enabled":true,"portals":{"staff":true,"guardian":false},"defaults":{"bell":true,"popup":true},"quiet":{"enabled":false,"start":"22:00","end":"08:00"},"mute":{"until":""},"presentation":{"durationSeconds":6,"volume":0.35},"rules":[{"id":"x","scope":"all","recipient":"everyone"}]}`
	if err := json.Unmarshal([]byte(raw), &p); err != nil {
		t.Fatal(err)
	}
	if p.Schema != 0 || !p.Enabled || p.Portals.Guardian || Evaluate(p, kind(t, "staff.booking_requests"), time.Now()).Any() {
		t.Fatalf("old policy %+v", p)
	}
}
