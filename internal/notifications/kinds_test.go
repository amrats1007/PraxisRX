package notifications

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestKindsAreCuratedAndPortalSpecific(t *testing.T) {
	ids := map[string]bool{}
	for _, k := range Kinds() {
		if ids[k.ID] || k.TitleAr == "" || k.TitleEn == "" || k.DescriptionAr == "" || k.DescriptionEn == "" || len(k.Sources) == 0 {
			t.Fatalf("incomplete or duplicate kind %+v", k)
		}
		ids[k.ID] = true
		if k.Portal != "staff" && k.Portal != "guardian" {
			t.Fatalf("kind %s has no portal", k.ID)
		}
		for _, s := range k.Sources {
			if core.RetiredBusinessCommand(s.Action) || s.TitleAr == "" || s.TitleEn == "" {
				t.Fatalf("kind %s has an unusable source %+v", k.ID, s)
			}
			if got, source, ok := SourceFor(k.Portal, s.Action); !ok || got.ID != k.ID || source.Action != s.Action {
				t.Fatalf("source %s does not resolve to %s", s.Action, k.ID)
			}
		}
	}
}

func TestRoutineAndAdministrativeEventsNeverNotify(t *testing.T) {
	for _, action := range []string{
		"backup.snapshot", "workday_rollover", "settings.update", "notification.policy.update", "holiday.calendar.changed",
		"visit.arrive", "visit.room_entry", "visit.room_exit", "visit.finish", "visit.queue", "visit.observations",
		"record.print", "record.update", "profile.create", "attachment.upload", "appointment.reorder", "appointment.funding",
		"user.create", "user.access", "password.change", "access_role.update", "print_template.publish", "policies.acknowledge",
		"reception.queue.changed", "booking_request.changed", "record.visibility.changed", "conversation.avatar.changed",
	} {
		for _, portal := range []string{"staff", "guardian"} {
			if k, _, ok := SourceFor(portal, action); ok {
				t.Fatalf("%s raises %s for %s", action, k.ID, portal)
			}
		}
	}
	// Each portal is notified only of what its people need to act on.
	if _, _, ok := SourceFor("guardian", "booking_request.create"); ok {
		t.Fatal("guardians must not be told about their own booking requests")
	}
	if _, _, ok := SourceFor("staff", "appointment.book"); ok {
		t.Fatal("staff must not be told about bookings their colleagues make")
	}
}

func TestSourceAcceptsOnlyItsProjections(t *testing.T) {
	_, booking, _ := SourceFor("staff", "booking_request.create")
	if !booking.Accept("booking_request.create") || !booking.Accept("booking_request.changed") || booking.Accept("reception.queue.changed") {
		t.Fatal("booking request projections")
	}
	_, result, _ := SourceFor("guardian", "test.result")
	if result.Accept("test.result") || !result.Accept("test.visibility.changed") {
		t.Fatal("guardian results are seen only through their privacy projection")
	}
	_, refund, _ := SourceFor("staff", "refund.request")
	if !refund.Accept("refund.request") || refund.Accept("reception.queue.changed") {
		t.Fatal("a coarse refresh is not a refund notification")
	}
}
