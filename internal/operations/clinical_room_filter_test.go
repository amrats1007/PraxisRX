package operations

import "testing"

func TestClinicalRoomListFiltersBeforePagination(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "older-room", "p", "in_room", "2026-10-05T08:00:00Z", 1)
	seedReceptionVisit(t, h, "newer-waiting", "q", "waiting", "2026-10-06T08:00:00Z", 2)
	code, out := h.call("staff", "GET", "visits?status=in_room&limit=1", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	items := out["data"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["id"] != "older-room" {
		t.Fatal("room filter must apply before the page limit", out)
	}
	if items[0].(map[string]any)["patientDob"] == nil {
		t.Fatal("room list needs its patient age", out)
	}
}
