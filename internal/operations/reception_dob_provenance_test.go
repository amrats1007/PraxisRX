package operations

import "testing"

func TestReceptionReadModelsRetainDateOfBirthEstimate(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec("UPDATE patients SET dob_estimated=1 WHERE id='p'"); err != nil {
		t.Fatal(err)
	}
	appointment := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "estimate-book")
	booking(t, h, "q", "2026-10-06T14:00:00+03:00", "known-book")
	assertRows := func(rows []any) {
		t.Helper()
		if len(rows) != 2 {
			t.Fatalf("expected both DOB sources: %v", rows)
		}
		for _, value := range rows {
			row := value.(map[string]any)
			if row["dobEstimated"] != (row["patientId"] == "p") {
				t.Fatalf("DOB provenance missing or changed to a number: %v", row)
			}
		}
	}
	assertRows(receptionData(t, h, "", "queue.read")["rows"].([]any))
	code, appointments := appointmentFilterGET(t, h, "?day=2026-10-06&sort=slot", "appointments.manage")
	if code != 200 {
		t.Fatalf("appointments %d", code)
	}
	assertRows(appointments)
	arrival(t, h, "p", appointment, "estimate-arrive")
	assertRows(receptionData(t, h, "", "queue.read")["rows"].([]any))
}
