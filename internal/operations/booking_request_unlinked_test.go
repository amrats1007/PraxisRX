package operations

import "testing"

// Removing a guardian's link withdraws that guardian's pending requests for the
// child, so reception is never left with a request it cannot book.
func TestBindingRevokeClosesPendingBookingRequests(t *testing.T) {
	h := bookingRequestHarness(t)
	if _, err := h.db.Exec(`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('b2','g','q','parent','s','2026-10-06T08:00:00Z','verified identity')`); err != nil {
		t.Fatal(err)
	}
	pending := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "pending")
	other := createBookingRequest(t, h, "q", "2026-10-06T14:00:00+03:00", "other-child")
	h.post("bindings/b/revoke", `{"reason":"Custody changed"}`, "revoke", 200)

	var status, reason string
	var version int
	if err := h.db.QueryRow("SELECT status,reason,version FROM booking_requests WHERE id=?", pending["id"]).Scan(&status, &reason, &version); err != nil {
		t.Fatal(err)
	}
	if status != "cancelled" || reason != "Custody changed" || version != 2 {
		t.Fatalf("revoked guardian request stayed open: %s %q v%d", status, reason, version)
	}
	var history int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM booking_request_history WHERE request_id=? AND version=2 AND status='cancelled' AND actor_id='s'", pending["id"]).Scan(&history); err != nil {
		t.Fatal(err)
	}
	if history != 1 {
		t.Fatalf("closure history rows: %d", history)
	}
	if err := h.db.QueryRow("SELECT status FROM booking_requests WHERE id=?", other["id"]).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "pending" {
		t.Fatalf("request for another child was closed: %s", status)
	}
}

// A request whose guardian lost authority by another route explains why it
// cannot be booked instead of reporting a missing item.
func TestBookingRequestApprovalExplainsLostGuardian(t *testing.T) {
	for change, want := range map[string]string{
		"UPDATE bindings SET revoked_at='2026-10-06T09:05:00Z' WHERE id='b'": "booking_request_guardian_unlinked",
		"UPDATE users SET active=0 WHERE id='g'":                             "booking_request_guardian_inactive",
	} {
		t.Run(want, func(t *testing.T) {
			h := bookingRequestHarness(t)
			request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
			if _, err := h.db.Exec(change); err != nil {
				t.Fatal(err)
			}
			code, out := h.call("staff", "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve")
			if code != 409 || out["error"].(map[string]any)["code"] != want {
				t.Fatalf("approval error: %d %v", code, out)
			}
		})
	}
}
