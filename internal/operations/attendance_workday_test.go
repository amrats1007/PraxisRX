package operations

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func TestSingleCutoffBookedAttendanceUsesOriginalDateUntilSix(t *testing.T) {
	for _, daily := range []bool{false, true} {
		for _, tc := range []struct {
			now, day string
			want     int
		}{
			{"2026-10-26T23:59:59+03:00", "2026-10-26", 200},
			{"2026-10-27T00:00:00+03:00", "2026-10-26", 200},
			{"2026-10-27T05:59:59+03:00", "2026-10-26", 200},
			{"2026-10-27T06:00:00+03:00", "2026-10-26", 409},
			{"2026-10-27T06:00:00+03:00", "2026-10-27", 200},
		} {
			t.Run(fmt.Sprintf("daily=%t/%s/%s", daily, tc.now, tc.day), func(t *testing.T) {
				h := setup(t)
				if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"closesAt":"06:00","closesNextDay":true}')) WHERE key='schedule'`); err != nil {
					t.Fatal(err)
				}
				setWorkdayClock(t, h, "2026-10-26T13:00:00+03:00")
				var id string
				if daily {
					id = dailyBooking(t, h, tc.day, 0, "book")["id"].(string)
				} else {
					id = booking(t, h, "p", tc.day+"T13:00:00+03:00", "book")
				}
				setWorkdayClock(t, h, tc.now)
				out := h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, id), "attend", tc.want)
				if tc.want == 409 {
					noAttendance(t, h)
					return
				}
				var day string
				if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id=?`, out["data"].(map[string]any)["id"]).Scan(&day); err != nil || day != tc.day {
					t.Fatal(day, err)
				}
			})
		}
	}
}

func TestSameDayCutoffCannotAdmitOldOrFutureBookingAfterClosure(t *testing.T) {
	for _, tc := range []struct {
		now, day string
		want     int
	}{
		{"2026-10-26T21:59:59+03:00", "2026-10-26", 200},
		{"2026-10-26T22:00:00+03:00", "2026-10-26", 409},
		{"2026-10-26T22:00:00+03:00", "2026-10-27", 409},
		{"2026-10-27T00:00:00+03:00", "2026-10-27", 200},
	} {
		t.Run(tc.now+"/"+tc.day, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"closesAt":"22:00","closesNextDay":false}')) WHERE key='schedule'`); err != nil {
				t.Fatal(err)
			}
			setWorkdayClock(t, h, "2026-10-26T13:00:00+03:00")
			id := dailyBooking(t, h, tc.day, 0, "book")["id"].(string)
			setWorkdayClock(t, h, tc.now)
			h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "attend", tc.want)
			if tc.want == 409 {
				noAttendance(t, h)
			}
		})
	}
}

func TestBookedAttendanceRequiresCurrentWorkday(t *testing.T) {
	for _, daily := range []bool{false, true} {
		for _, tc := range []struct {
			name, now, bookingDay string
			wantStatus            int
		}{
			{"previous date", "2026-10-23T13:00:00+03:00", "2026-10-22", 409},
			{"future date", "2026-10-23T13:00:00+03:00", "2026-10-24", 409},
			{"current date", "2026-10-23T13:00:00+03:00", "2026-10-23", 200},
			{"after midnight", "2026-10-24T00:30:00+03:00", "2026-10-23", 200},
			{"next calendar date before noon", "2026-10-24T00:30:00+03:00", "2026-10-24", 409},
			{"last instant", "2026-10-24T11:59:59+03:00", "2026-10-23", 200},
			{"old date at boundary", "2026-10-24T12:00:00+03:00", "2026-10-23", 409},
			{"new date at boundary", "2026-10-24T12:00:00+03:00", "2026-10-24", 200},
		} {
			t.Run(fmt.Sprintf("daily=%t/%s", daily, tc.name), func(t *testing.T) {
				h := setup(t)
				enableNoonWorkday(t, h)
				if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday.endsAt','12:00','$.workday.endsNextDay',json('true')) WHERE key='schedule'`); err != nil {
					t.Fatal(err)
				}
				setWorkdayClock(t, h, "2026-10-23T12:00:00+03:00")
				var id string
				if daily {
					id = dailyBooking(t, h, tc.bookingDay, 0, "book")["id"].(string)
				} else {
					id = booking(t, h, "p", tc.bookingDay+"T13:00:00+03:00", "book")
				}
				setWorkdayClock(t, h, tc.now)
				body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1,"paymentMode":"cash"}`, id)
				out := h.post("visits", body, "attend", tc.wantStatus)
				if tc.wantStatus == 409 {
					if out["error"].(map[string]any)["code"] != "attendance_day_mismatch" {
						t.Fatal(out)
					}
					noAttendance(t, h)
					var unchanged int
					if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments a WHERE a.id=? AND a.status='scheduled' AND a.arrived_at IS NULL AND a.version=1 AND NOT EXISTS (SELECT 1 FROM appointment_payment_choices WHERE appointment_id=a.id)`, id).Scan(&unchanged); err != nil || unchanged != 1 {
						t.Fatal("rejected attendance changed the booking", unchanged, err)
					}
					if daily {
						checkPosition(t, h, id, tc.bookingDay, 1, 1, true)
					}
					return
				}
				var operatingDay string
				if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id=?`, out["data"].(map[string]any)["id"]).Scan(&operatingDay); err != nil || operatingDay != tc.bookingDay {
					t.Fatal(operatingDay, err)
				}
			})
		}
	}
}

func TestBookedAttendanceReplaySurvivesWorkdayRollover(t *testing.T) {
	h := setup(t)
	enableNoonWorkday(t, h)
	setWorkdayClock(t, h, "2026-10-23T12:00:00+03:00")
	id := dailyBooking(t, h, "2026-10-23", 0, "book")["id"].(string)
	body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, id)
	first := h.post("visits", body, "attend", 200)["data"].(map[string]any)
	setWorkdayClock(t, h, "2026-10-24T12:00:00+03:00")
	replay := h.post("visits", body, "attend", 200)["data"].(map[string]any)
	if replay["id"] != first["id"] {
		t.Fatal(first, replay)
	}
	var count int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
}

func TestBookedAttendanceUsesOneInstantAcrossWorkdayBoundary(t *testing.T) {
	h := setup(t)
	enableNoonWorkday(t, h)
	setWorkdayClock(t, h, "2026-10-23T12:00:00+03:00")
	id := dailyBooking(t, h, "2026-10-23", 0, "book")["id"].(string)
	if err := h.e.SyncWorkday(context.Background()); err != nil {
		t.Fatal(err)
	}
	before, _ := time.Parse(time.RFC3339Nano, "2026-10-24T08:59:59.999Z")
	calls := 0
	h.e.Now = func() time.Time {
		calls++
		if calls == 1 {
			return before
		}
		return before.Add(time.Second)
	}
	h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "attend", 200)
	var day string
	if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration`).Scan(&day); err != nil || day != "2026-10-23" {
		t.Fatal(day, err)
	}
}

func TestBookedAttendanceWithoutWorkdayUsesCairoBookingDate(t *testing.T) {
	for _, tc := range []struct {
		start string
		want  int
	}{
		{"2026-10-22T22:00:00Z", 200}, // 01:00 on 23 October in Cairo.
		{"2026-10-21T22:00:00Z", 409},
		{"2026-10-23T22:00:00Z", 409},
	} {
		t.Run(tc.start, func(t *testing.T) {
			h := setup(t)
			setWorkdayClock(t, h, "2026-10-23T01:30:00+03:00")
			id := booking(t, h, "p", tc.start, "book")
			out := h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "attend", tc.want)
			if tc.want == 409 {
				if out["error"].(map[string]any)["code"] != "attendance_day_mismatch" {
					t.Fatal(out)
				}
				noAttendance(t, h)
			}
		})
	}
}
