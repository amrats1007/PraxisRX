package operations

import (
	"reflect"
	"testing"
	"time"
)

func TestHistoricalAppointmentMutationsRejectOriginalCairoDay(t *testing.T) {
	for _, tc := range []struct {
		name, method, suffix, body string
	}{
		{"move old booking into future", "PUT", "", updateBody(1, "2026-10-08T13:00:00+03:00")},
		{"cancel", "POST", "/cancel", `{"version":1,"reason":"Changed plans"}`},
		{"no show", "POST", "/no-show", `{"version":1,"reason":"Absent"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			// UTC is still October 6, but Cairo has entered October 7.
			h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 5, 0, 0, time.UTC) }
			seedCapacityAppointment(t, h, "historical", "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", "scheduled", "normal")
			before := swapState(t, h)
			code, out := h.call("staff", tc.method, "appointments/historical"+tc.suffix, tc.body, "history-mutation")
			if code != 409 || out["error"].(map[string]any)["code"] != "appointment_read_only" {
				t.Fatal("past Cairo day must be read-only", code, out)
			}
			if after := swapState(t, h); before != after {
				t.Fatal("historical mutation changed appointment or command side effects", before, after)
			}
		})
	}
}

func TestCurrentCairoDayAppointmentMutationsRemainAvailable(t *testing.T) {
	for _, tc := range []struct {
		name, method, suffix, start, end, body string
		now                                    time.Time
	}{
		{
			name: "cancel elapsed time on current day", method: "POST", suffix: "/cancel",
			start: "2026-10-06T06:00:00Z", end: "2026-10-06T06:20:00Z",
			body: `{"version":1,"reason":"Changed plans"}`, now: time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC),
		},
		{
			name: "no show after grace on current day", method: "POST", suffix: "/no-show",
			start: "2026-10-06T06:00:00Z", end: "2026-10-06T06:20:00Z",
			body: `{"version":1,"reason":"Absent"}`, now: time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC),
		},
		{
			name: "move elapsed time on current day", method: "PUT",
			start: "2026-10-06T06:00:00Z", end: "2026-10-06T06:20:00Z",
			body: updateBody(1, "2026-10-07T13:00:00+03:00"), now: time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC),
		},
		{
			name: "Cairo current day differs from UTC date", method: "POST", suffix: "/cancel",
			start: "2026-10-06T21:00:00Z", end: "2026-10-06T21:20:00Z",
			body: `{"version":1,"reason":"Changed plans"}`, now: time.Date(2026, 10, 7, 0, 5, 0, 0, time.UTC),
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			h.e.Now = func() time.Time { return tc.now }
			seedCapacityAppointment(t, h, "current", tc.start, tc.end, "scheduled", "normal")
			code, out := h.call("staff", tc.method, "appointments/current"+tc.suffix, tc.body, "current-mutation")
			if code != 200 {
				t.Fatal("same Cairo day must preserve existing mutation rules", code, out)
			}
		})
	}
}

func TestAppointmentMutationReplaySurvivesCairoDayRollover(t *testing.T) {
	for _, tc := range []struct {
		name, method, suffix, body string
	}{
		{"update", "PUT", "", updateBody(1, "2026-10-06T14:00:00+03:00")},
		{"cancel", "POST", "/cancel", `{"version":1,"reason":"Changed plans"}`},
		{"no show", "POST", "/no-show", `{"version":1,"reason":"Absent"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			seedCapacityAppointment(t, h, "replay", "2026-10-06T06:00:00Z", "2026-10-06T06:20:00Z", "scheduled", "normal")
			path := "appointments/replay" + tc.suffix
			code, out := h.call("staff", tc.method, path, tc.body, "confirmed-mutation")
			if code != 200 {
				t.Fatal("original command", code, out)
			}
			before := swapState(t, h)
			h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 5, 0, 0, time.UTC) }
			code, replay := h.call("staff", tc.method, path, tc.body, "confirmed-mutation")
			if code != 200 || !reflect.DeepEqual(out, replay) {
				t.Fatal("retry must return immutable confirmed response after day rollover", code, replay, out)
			}
			if after := swapState(t, h); before != after {
				t.Fatal("retry repeated side effects", before, after)
			}
		})
	}
}

func TestGuardianHistoricalCancellationPolicyIsPreserved(t *testing.T) {
	h := setup(t)
	seedCapacityAppointment(t, h, "guardian-history", "2026-10-05T10:00:00Z", "2026-10-05T10:20:00Z", "scheduled", "normal")
	code, out := h.call("guardian", "POST", "appointments/guardian-history/cancel", `{"version":1,"reason":"Changed plans"}`, "guardian-cancel")
	if code != 200 {
		t.Fatal("staff list read-only rule must not change guardian cancellation policy", code, out)
	}
}
