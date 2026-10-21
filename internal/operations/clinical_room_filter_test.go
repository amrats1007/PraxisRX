package operations

import "testing"

func TestClinicalRoomListFiltersBeforePagination(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET dob='2020-05-17',dob_estimated=1,gender='female',address='Room patient address' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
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
	patient := items[0].(map[string]any)
	if patient["patientGender"] != "female" || patient["patientAddress"] != "Room patient address" || patient["patientDobEstimated"] == nil {
		t.Fatal("room list needs its patient demographics", patient)
	}
}
