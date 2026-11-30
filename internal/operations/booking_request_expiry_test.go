package operations

import (
	"testing"
	"time"
)

// With automatic visit closure active, a pending request lapses when its day's
// visits close, not when the clinic hours of that day end.
func TestPendingRequestExpiresAtAutomaticVisitClosure(t *testing.T) {
	h := bookingRequestHarness(t)
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Cough"}`, "closure-request")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	cairo := time.FixedZone("Cairo", 3*3600)
	// Clinic hours end at 20:00; visits for the day close at 06:00 the next day.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 22, 0, 0, 0, cairo) }
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"closesAt":"06:00","closesNextDay":true}')),version=version+1 WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	// reception returns the request's row in the reception list for a status
	// filter, or nil when the filter leaves it out.
	reception := func(filter string) map[string]any {
		t.Helper()
		code, out := h.call("staff", "GET", "reception/followups?includeGuardian=true&source=guardian_portal&status="+filter, "", "")
		if code != 200 {
			t.Fatalf("reception %s: %d %v", filter, code, out)
		}
		for _, row := range out["data"].([]any) {
			if entry := row.(map[string]any); entry["id"] == id {
				return entry
			}
		}
		return nil
	}
	status := func(want string) {
		t.Helper()
		code, out := h.call("guardian", "GET", "booking-requests/"+id, "", "")
		if code != 200 || out["data"].(map[string]any)["effectiveStatus"] != want {
			t.Fatalf("want %s: %d %v", want, code, out)
		}
		code, out = h.call("guardian", "GET", "booking-requests?status="+want+"&limit=5", "", "")
		if code != 200 || len(out["data"].([]any)) != 1 {
			t.Fatalf("%s filter: %d %v", want, code, out)
		}
		// Reception's pending list drops a lapsed request; "all" keeps it,
		// marked expired, for a late booking.
		pending, all := reception("pending"), reception("all")
		if (want == "pending") != (pending != nil) || all == nil || all["bookingStatus"] != want ||
			all["guardianRequest"].(map[string]any)["effectiveStatus"] != want {
			t.Fatalf("reception for %s: pending=%v all=%v", want, pending, all)
		}
		if expired := reception("expired"); (want == "expired") != (expired != nil) {
			t.Fatalf("reception expired filter for %s: %v", want, expired)
		}
	}
	status("pending")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 5, 59, 0, 0, cairo) }
	status("pending")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 6, 0, 0, 0, cairo) }
	status("expired")
	code, out = h.call("guardian", "GET", "booking-requests?status=history&limit=5", "", "")
	if code != 200 || out["data"].(map[string]any)["total"] != float64(1) {
		t.Fatalf("history missed the lapsed request: %d %v", code, out)
	}
	var stored string
	h.db.QueryRow("SELECT status FROM booking_requests WHERE id=?", id).Scan(&stored)
	if stored != "pending" {
		t.Fatalf("GET persisted expiry: %s", stored)
	}

	// A request the guardian cancelled is closed history: reception lists it
	// only under "all", marked cancelled.
	code, out = h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-08","visitType":"consult","priority":"normal","chiefComplaint":"Cough"}`, "cancel-request")
	if code != 200 {
		t.Fatal(code, out)
	}
	id = out["data"].(map[string]any)["id"].(string)
	if code, out = h.call("guardian", "POST", "booking-requests/"+id+"/cancel", `{"version":1,"reason":"Changed plans"}`, "cancel-it"); code != 200 {
		t.Fatal(code, out)
	}
	all := reception("all")
	if reception("pending") != nil || all == nil || all["bookingStatus"] != "cancelled" || reception("cancelled") == nil {
		t.Fatalf("cancelled request in reception: %v", all)
	}
}
