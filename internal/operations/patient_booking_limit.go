package operations

import (
	"context"
	"database/sql"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/workday"
)

// The saved booking date owns daily bookings, including restored legacy timed
// bookings. Otherwise derive the civil date in Cairo, including its DST rules.
func appointmentCivilDay(day, start string) (string, error) {
	if day != "" {
		if _, err := clinicDay(day); err != nil {
			return "", err
		}
		return day, nil
	}
	at, err := timeValue(start)
	if err != nil {
		return "", err
	}
	return at.In(workday.Location()).Format("2006-01-02"), nil
}

// Run inside the same Engine.Command transaction as the reservation write.
// Commands serialize checks and writes, while confirmed idempotent replays
// return their saved receipt before entering this guard.
func (s *Service) requirePatientBooking(ctx context.Context, tx *sql.Tx, patient, day, exclude string, direct ...bool) error {
	policy, err := registrationPolicy(ctx, tx)
	if err != nil {
		return err
	}
	isDirect := len(direct) > 0 && direct[0]
	root, err := canonicalPatient(ctx, tx, patient)
	if err != nil {
		return err
	}
	today := s.e.CommandTime(tx).In(workday.Location()).Format("2006-01-02")
	bookings, err := tx.QueryContext(ctx, `SELECT COALESCE(bp.booking_day,''),a.start_at,
 EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id AND `+core.OpenVisitSQL("v")+`)
 FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE a.patient_id IN `+staffPatientFamily+` AND a.status<>'cancelled' AND a.id<>?`, root, exclude)
	if err != nil {
		return err
	}
	defer bookings.Close()
	pending := false
	for bookings.Next() {
		var savedDay, start string
		var closed bool
		if err := bookings.Scan(&savedDay, &start, &closed); err != nil {
			return err
		}
		savedDay, err = appointmentCivilDay(savedDay, start)
		if err != nil {
			return err
		}
		// Closing an attended visit permits another date, never a second
		// booking on its original day. Cancelled bookings reserve no date.
		if savedDay == day && !(policy.AllowMultipleSameDayBookings || isDirect && policy.AllowDirectWithUpcoming) {
			return core.E("patient_booking_same_day", 409)
		}
		if savedDay >= today && !closed && !(savedDay == day && policy.AllowMultipleSameDayBookings) {
			pending = true
		}
	}
	if err := bookings.Err(); err != nil {
		return err
	}
	if pending && !(policy.AllowBookingWithUpcoming && !isDirect || policy.AllowDirectWithUpcoming && isDirect) {
		return core.E("patient_booking_pending", 409)
	}
	return nil
}
