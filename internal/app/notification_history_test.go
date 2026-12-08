package app

import "testing"

func TestNotificationHistoryKindDateAndPaging(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "admin", "staff", []string{"*"})
	reader := fileActor(t, a, "reader", "staff", []string{"clinical.read"})
	// Fixture events are dated in the past; the accounts must predate them.
	execFixture(t, a, `UPDATE users SET created_at='2026-01-01T00:00:00Z' WHERE id IN ('reader','admin')`)
	outboxEvent(t, a, "result", "other", "test.guardian_submit", "order", "2026-10-23T20:00:00Z")
	outboxEvent(t, a, "booking", "other", "booking_request.create", "child", "2026-10-23T10:00:00Z")
	outboxEvent(t, a, "start-fraction", "other", "test.guardian_submit", "order", "2026-10-22T21:00:00.123Z")
	outboxEvent(t, a, "next-day", "other", "test.guardian_submit", "order", "2026-10-23T21:00:00Z")
	outboxEvent(t, a, "routine", "other", "visit.room_entry", "v", "2026-10-23T12:00:00Z")
	base := "/api/v1/staff/notification-settings/history"

	results := notificationFeedItems(t, fileJSON(t, a, admin, "GET", base+"?kind=staff.guardian_results&limit=100", "", ""))
	if len(results) != 6 {
		t.Fatalf("three results for two recipients: %v", results)
	}
	for _, raw := range results {
		item := raw.(map[string]any)
		if item["kind"] != "staff.guardian_results" || item["titleAr"] == "إشعار" || item["recipientPortal"] != "staff" {
			t.Fatal(item)
		}
	}
	bookings := notificationFeedItems(t, fileJSON(t, a, admin, "GET", base+"?kind=staff.booking_requests", "", ""))
	if len(bookings) != 1 || bookings[0].(map[string]any)["recipientName"] == "" || bookings[0].(map[string]any)["eventId"] != "booking" {
		t.Fatalf("only reviewers receive booking requests: %v", bookings)
	}
	fileStatus(t, fileJSON(t, a, admin, "GET", base+"?kind=visit.room_entry", "", ""), 400)
	fileStatus(t, fileJSON(t, a, admin, "GET", base+"?from=yesterday", "", ""), 400)

	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/notifications/result/read", "", `{}`), 200)
	read := 0
	for _, raw := range notificationFeedItems(t, fileJSON(t, a, admin, "GET", base+"?limit=100", "", "")) {
		item := raw.(map[string]any)
		if item["eventId"] == "routine" {
			t.Fatal("a routine event reached the log", item)
		}
		if item["read"] == true {
			read++
		}
	}
	if read != 1 {
		t.Fatalf("read state is per recipient: %d", read)
	}

	page := fileJSON(t, a, admin, "GET", base+"?limit=1", "", "")
	first := notificationFeedItems(t, page)
	next := fileData(t, page)["nextBefore"].(string)
	if next == "" || fileData(t, page)["hasMore"] != true {
		t.Fatal("history pagination missing cursor")
	}
	secondItems := notificationFeedItems(t, fileJSON(t, a, admin, "GET", base+"?limit=1&before="+next, "", ""))
	if len(secondItems) != 1 || first[0].(map[string]any)["id"] == secondItems[0].(map[string]any)["id"] {
		t.Fatal("history pagination duplicated row")
	}
	day := notificationFeedItems(t, fileJSON(t, a, admin, "GET", base+"?kind=staff.guardian_results&from=2026-10-23&to=2026-10-23", "", ""))
	if len(day) != 4 {
		t.Fatal("Cairo date bounds lost the fractional first second or included the following midnight", day)
	}
}
