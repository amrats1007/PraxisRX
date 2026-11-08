package operations

import "testing"

func TestVisitEventTimelineIntakeMustNotInventRegistrationTimeChange(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	timelineReceipt(t, h, "review-intake", "s", "visit.observations", "timeline-visit", "2026-10-06T08:07:00Z", `{"id":"timeline-visit","patientId":"p","createdAt":"2026-10-06T08:05:00Z","chiefComplaint":"new complaint","observations":{"height":{"value":80,"unit":"cm","posture":"standing","measuredAt":"2026-10-06T08:04:00Z"}},"observationHistory":[{"chiefComplaint":"old complaint","observations":{},"actorId":"s","createdAt":"2026-10-06T08:07:00Z","reason":"correct measurement"}],"version":2}`)
	code, events, response := timelineRead(t, h, "", timelineDoctor())
	if code != 200 {
		t.Fatal(code, response.Body.String())
	}
	intakes := timelineAction(events, "visit.observations")
	if len(intakes) != 1 {
		t.Fatalf("expected one intake event, got %d", len(intakes))
	}
	if len(intakes[0]["changes"].([]any)) != 2 {
		t.Fatalf("expected complaint and measurements only, got %v", intakes[0]["changes"])
	}
	for _, raw := range intakes[0]["changes"].([]any) {
		change := raw.(map[string]any)
		if change["field"] == "createdAt" {
			t.Fatalf("intake invented registration-time change: before=%v after=%v", change["before"], change["after"])
		}
	}
}
