package operations

import "testing"

func TestMergePreviewRetainsDailyBookingDateAndPosition(t *testing.T) {
	h := setup(t)
	booked := dailyBooking(t, h, "2026-10-16", 3, "merge-daily-booking")
	preview := mergePreview(t, h)
	appointments := preview["activeAppointments"].([]any)
	if len(appointments) != 1 {
		t.Fatal(appointments)
	}
	row := appointments[0].(map[string]any)
	if row["id"] != booked["id"] || row["bookingDay"] != "2026-10-16" || row["bookingOrder"] != float64(3) || row["startAt"] != "" {
		t.Fatal("daily booking lost its date or position in identity review", row)
	}
	oldToken := preview["reviewToken"]
	dailyBookingForPatient(t, h, bookingPatient(t, h, "position-peer"), "2026-10-16", 1, "merge-insert-before")
	if mergePreview(t, h)["reviewToken"] == oldToken {
		t.Fatal("position shift did not invalidate identity review")
	}
}
