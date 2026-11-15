package operations

import (
	"fmt"
	"testing"
	"time"
)

func TestDefaultQueueScheduledTimeAndManualOverrideAreReasonedAndDayScoped(t *testing.T) {
	h := setup(t)
	allowOpenVisitBookings(t, h)
	h.db.Exec(`INSERT INTO patients(id,name,dob,gender,created_at) VALUES('r','Third child','2023-01-01','unknown','2026-10-06T08:00:00Z')`)
	bookArrive := func(patient, localTime, key string) string {
		appointment := h.post("appointments", `{"patientId":"`+patient+`","startAt":"`+localTime+`","visitType":"consult","priority":"normal","source":"staff"}`, key+"book", 200)["data"].(map[string]any)["id"].(string)
		return h.post("visits", `{"patientId":"`+patient+`","appointmentId":"`+appointment+`","visitType":"consult","priority":"normal","slotAt":"`+localTime+`"}`, key+"arrive", 200)["data"].(map[string]any)["id"].(string)
	}
	later := bookArrive("p", "2026-10-06T13:00:00+03:00", "later")
	earlier := bookArrive("q", "2026-10-06T12:00:00+03:00", "earlier")
	var lateRank, earlyRank, version int64
	h.db.QueryRow("SELECT queue_order,version FROM visits WHERE id=?", later).Scan(&lateRank, &version)
	h.db.QueryRow("SELECT queue_order FROM visits WHERE id=?", earlier).Scan(&earlyRank)
	if earlyRank >= lateRank {
		t.Fatal("arrival order overrode scheduled order", earlyRank, lateRank)
	}
	h.post("visits/"+later+"/queue", fmt.Sprintf(`{"version":%d,"queueOrder":1,"reason":"Urgent reassignment by staff"}`, version), "manual", 200)
	third := bookArrive("r", "2026-10-06T12:30:00+03:00", "third")
	h.db.QueryRow("SELECT queue_order FROM visits WHERE id=?", later).Scan(&lateRank)
	var thirdRank int64
	h.db.QueryRow("SELECT queue_order FROM visits WHERE id=?", third).Scan(&thirdRank)
	if lateRank != 1 || thirdRank != 3 {
		t.Fatal("manual cohort order lost", lateRank, thirdRank)
	}
	var reason string
	h.db.QueryRow("SELECT json_extract(body,'$.reason') FROM registry_history WHERE json_extract(body,'$.action')='queue_override'").Scan(&reason)
	if reason != "Urgent reassignment by staff" {
		t.Fatal("queue reason was not retained", reason)
	}
	h.db.Exec(`UPDATE visits SET status='post_consultation'`)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	later = bookArrive("p", "2026-10-07T13:00:00+03:00", "nextlater")
	earlier = bookArrive("q", "2026-10-07T12:00:00+03:00", "nextearlier")
	h.db.QueryRow("SELECT queue_order FROM visits WHERE id=?", later).Scan(&lateRank)
	h.db.QueryRow("SELECT queue_order FROM visits WHERE id=?", earlier).Scan(&earlyRank)
	if earlyRank >= lateRank {
		t.Fatal("historical manual override stuck to next day", earlyRank, lateRank)
	}
}
