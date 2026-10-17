package clinic

import "testing"

func TestReportAppointmentMetricsIncludeExplicitBookingDaysWithoutFabricatedTimes(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at,arrived_at) VALUES
 ('day-scheduled','p','','','consult','normal','staff',1000,'scheduled','s','2026-10-06T08:00:00Z',NULL),
 ('day-cancelled','p','','','consult','normal','staff',1000,'cancelled','s','2026-10-06T08:00:00Z',NULL),
 ('day-noshow','p','','','consult','normal','staff',1000,'no_show','s','2026-10-06T08:00:00Z',NULL),
 ('day-late','p','','','consult','normal','staff',1000,'no_show','s','2026-10-06T08:00:00Z','2026-10-06T09:00:00Z'),
 ('other-day','p','','','consult','normal','staff',1000,'scheduled','s','2026-10-06T08:00:00Z',NULL),
 ('timed','p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','staff',1000,'scheduled','s','2026-10-06T08:00:00Z',NULL);
 INSERT INTO appointment_booking_positions VALUES('day-scheduled','2026-10-06',1,1),('day-cancelled','2026-10-06',2,0),('day-noshow','2026-10-06',3,1),('day-late','2026-10-06',4,1),('other-day','2026-10-07',1,1);`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	for key, want := range map[string]float64{"appointmentCount": 5, "cancelledAppointments": 1, "noShows": 2, "lateArrivals": 1, "unarrivedNoShows": 1, "noShowRate": 0.5} {
		if data[key] != want {
			t.Fatal(key, data[key], want)
		}
	}
	code, out = h.call("staff", "GET", "reports?from=2026-10-07&to=2026-10-07", "", "")
	if code != 200 || out["data"].(map[string]any)["appointmentCount"] != float64(1) {
		t.Fatal(code, out)
	}
}
