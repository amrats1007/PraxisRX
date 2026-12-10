package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"slices"
	"time"
	"unicode/utf8"
)

func (s *Service) scheduling(m *http.ServeMux, mw core.Middleware) {
	s.holidayRoutes(m, mw)
	s.route(m, mw, "GET", "staff/reception/slots", "queue.manage|visits.manage", s.receptionSlots)
	s.route(m, mw, "GET", "staff/reception/booking-position", "appointments.manage", s.bookingPosition)
	for _, portal := range []string{"staff", "guardian"} {
		s.route(m, mw, "GET", portal+"/appointments", "appointments.manage", s.appointments)
		s.route(m, mw, "GET", portal+"/appointments/slots", "appointments.manage", s.slots)
		s.route(m, mw, "POST", portal+"/appointments", "appointments.manage", s.book)
		s.route(m, mw, "POST", portal+"/appointments/{id}/cancel", "appointments.manage", s.cancelAppointment)
	}
	s.route(m, mw, "POST", "staff/appointments/{id}/no-show", "appointments.manage", s.noShow)
	s.route(m, mw, "POST", "staff/appointments/{id}/restore", "appointments.manage", s.restoreAppointment)
	s.route(m, mw, "PUT", "staff/appointments/{id}", "appointments.manage", s.updateAppointment)
	s.route(m, mw, "POST", "staff/appointments/{id}/swap", "appointments.manage", s.swapAppointments)
	s.route(m, mw, "POST", "staff/appointments/{id}/reorder", "appointments.manage", s.reorderAppointments)
}
func schedule(ctx context.Context, q queryer) (config.Schedule, error) {
	var raw string
	var out config.Schedule
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='schedule'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return out, core.E("schedule_not_configured", 409)
	}
	if err != nil {
		return out, err
	}
	if json.Unmarshal([]byte(raw), &out) != nil {
		return out, core.E("invalid_schedule", 409)
	}
	if core.ActorFrom(ctx).Portal == "staff" {
		err = out.ValidateVisitCatalog()
	} else {
		err = out.Validate()
	}
	if err != nil {
		return out, core.E("invalid_schedule", 409)
	}
	return out, nil
}
func visitPrice(c config.Schedule, id, priority string) (config.VisitType, int, int64, error) {
	return retainedVisitPrice(c, id, priority, "")
}

// retainedVisitPrice also accepts retained, the type an existing booking or
// visit already has, after that type is disabled. Every other id must be an
// enabled type, so disabling still removes a type from new choices.
func retainedVisitPrice(c config.Schedule, id, priority, retained string) (config.VisitType, int, int64, error) {
	v, ok := c.Type(id)
	if !ok && id != "" && id == retained {
		v, ok = c.ConfiguredType(id)
	}
	if !ok || (priority != "normal" && priority != "urgent") {
		return v, 0, 0, core.E("invalid_visit_type", 400)
	}
	minutes, price := v.DurationMinutes, v.PriceMinor
	// Staff registration does not require duration configuration. Guardian
	// schedule loading already enforces its configured duration bounds.
	if minutes < 5 || minutes > 240 {
		minutes = 20
	}
	if priority == "urgent" {
		if v.UrgentPriceMinor != nil {
			price = *v.UrgentPriceMinor
		}
	}
	return v, minutes, price, nil
}
func clinicDay(day string) (time.Time, error) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return time.Time{}, err
	}
	// Parse the civil date at noon: Cairo spring DST can skip midnight.
	t, err := time.ParseInLocation("2006-01-02 15:04", day+" 12:00", loc)
	if err != nil {
		return time.Time{}, core.E("invalid_date", 400)
	}
	midnight := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, loc)
	if midnight.Format("2006-01-02") != day {
		// Go may normalize the missing midnight backwards; the next hour is the
		// first instant of the requested Cairo civil day.
		midnight = midnight.Add(time.Hour)
	}
	return midnight, nil
}
func nextClinicDay(day time.Time) (time.Time, error) {
	next := time.Date(day.Year(), day.Month(), day.Day(), 12, 0, 0, 0, day.Location()).AddDate(0, 0, 1)
	return clinicDay(next.Format("2006-01-02"))
}

type workingPeriod struct{ open, close time.Time }

// workingPeriods returns the day's opening periods in order; none means closed.
func workingPeriods(c config.Schedule, day time.Time) []workingPeriod {
	at := func(value string) time.Time {
		clock, _ := time.Parse("15:04", value)
		return time.Date(day.Year(), day.Month(), day.Day(), clock.Hour(), clock.Minute(), 0, 0, day.Location())
	}
	var periods []workingPeriod
	for _, hours := range c.HoursForDay(day.Weekday()) {
		periods = append(periods, workingPeriod{at(hours.Opens), at(hours.Closes)})
	}
	return periods
}

// fits reports whether the whole interval lies within this period.
func (p workingPeriod) fits(start, end time.Time) bool {
	return !start.Before(p.open) && !end.After(p.close)
}

type appointmentInput struct {
	FollowupRecordID      string  `json:"followupRecordId,omitempty"`
	FollowupRecordVersion int64   `json:"followupRecordVersion,omitempty"`
	PatientID             string  `json:"patientId"`
	StartAt               string  `json:"startAt"`
	Day                   string  `json:"day,omitempty"`
	BookingOrder          *int64  `json:"bookingOrder,omitempty"`
	VisitType             string  `json:"visitType"`
	Priority              string  `json:"priority"`
	Source                string  `json:"source"`
	Notes                 string  `json:"notes"`
	DoctorNote            *string `json:"doctorNote,omitempty"`
	ChiefComplaint        *string `json:"chiefComplaint,omitempty"`
	PaymentMode           *string `json:"paymentMode,omitempty"`
	TransferType          string  `json:"transferType,omitempty"`
	CapacityOverride      bool    `json:"capacityOverride,omitempty"`
}

type reservationOptions struct {
	WalkIn               bool
	ExcludeAppointmentID string
	CancelledEdit        bool
	// HolidayAction is selected by the trusted command branch, never by Source.
	HolidayAction holidays.Action
	// Notes-only edits retain the original interval after catalog changes,
	// including timed bookings that acquired a daily position on restoration.
	PreserveStartAt string
	PreserveEndAt   string
	// Existing trusted intake is used for policy validation only, never rewritten.
	PolicyComplaint *string
	// RetainedVisitType is the edited booking's saved type. It may be kept
	// after the type is disabled; switching to another type needs an enabled one.
	RetainedVisitType string
	// BlockPendingRequest refuses a new reception booking or walk-in
	// registration on a day the patient already has a guardian request
	// waiting for review.
	BlockPendingRequest bool
	// RequestApproval books a guardian request the clinic already received:
	// stopping new bookings does not freeze requests waiting for review.
	RequestApproval bool
}

func canonicalPatient(ctx context.Context, q queryer, id string) (string, error) {
	root, err := identity.CanonicalPatient(ctx, q, id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.E("not_found", 404)
	}
	if errors.Is(err, identity.ErrIdentityCycle) {
		return "", core.E("invalid_patient_identity", 409)
	}
	return root, err
}

func (s *Service) reserveTx(ctx context.Context, tx *sql.Tx, a core.Actor, in appointmentInput, opts reservationOptions) (map[string]any, error) {
	if opts.CancelledEdit && (in.BookingOrder != nil || opts.ExcludeAppointmentID == "" || core.ActorFrom(ctx).Portal != "staff") {
		return nil, core.E("invalid_input", 400)
	}
	if in.Day != "" {
		if core.ActorFrom(ctx).Portal != "staff" || opts.WalkIn {
			return nil, core.E("forbidden", 403)
		}
		if in.StartAt != "" {
			return nil, core.E("invalid_input", 400)
		}
		if _, err := clinicDay(in.Day); err != nil {
			return nil, err
		}
	} else if in.BookingOrder != nil {
		return nil, core.E("invalid_input", 400)
	}
	if in.CapacityOverride && core.ActorFrom(ctx).Portal != "staff" {
		return nil, core.E("forbidden", 403)
	}
	root, err := canonicalPatient(ctx, tx, in.PatientID)
	if err != nil {
		return nil, err
	}
	if a.Portal == "staff" && opts.ExcludeAppointmentID == "" {
		in.PatientID = root
	}
	if a.Portal == "guardian" {
		if err := bound(ctx, tx, a, in.PatientID); err != nil {
			return nil, err
		}
		in.Source = "guardian"
	}
	if !req(in.Source) {
		return nil, core.E("booking_source_required", 400)
	}
	if utf8.RuneCountInString(in.Source) > 100 {
		return nil, core.E("invalid_input", 400)
	}
	if len(in.Notes) > 10000 {
		return nil, core.E("invalid_input", 400)
	}
	c, err := schedule(ctx, tx)
	if err != nil {
		return nil, err
	}
	_, duration, price, err := retainedVisitPrice(c, in.VisitType, in.Priority, opts.RetainedVisitType)
	if err != nil {
		return nil, err
	}
	staffRegistration := core.ActorFrom(ctx).Portal == "staff"
	if staffRegistration && opts.WalkIn && in.StartAt == "" {
		in.StartAt = core.Time(s.e.CommandTime(tx))
	}
	var start time.Time
	if in.Day == "" || opts.PreserveStartAt != "" {
		startText := in.StartAt
		if opts.PreserveStartAt != "" {
			startText = opts.PreserveStartAt
		}
		start, err = timeValue(startText)
		if err != nil {
			return nil, err
		}
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	local := start.In(loc)
	end := start.Add(time.Duration(duration) * time.Minute)
	if opts.PreserveEndAt != "" {
		end, err = timeValue(opts.PreserveEndAt)
		if err != nil {
			return nil, err
		}
		if !end.After(start) {
			return nil, core.E("invalid_input", 400)
		}
	}
	if opts.HolidayAction != "" {
		if in.Day != "" && opts.PreserveStartAt == "" {
			err = s.requireHolidayDay(ctx, tx, opts.HolidayAction, in.Day)
		} else {
			err = s.requireHolidayInterval(ctx, tx, opts.HolidayAction, start, end)
		}
		if err != nil {
			return nil, err
		}
	}
	if !opts.CancelledEdit {
		policyInput := in
		if opts.ExcludeAppointmentID != "" && in.ChiefComplaint == nil {
			complaint, err := bookingPolicyComplaint(ctx, tx, opts.ExcludeAppointmentID)
			if err != nil {
				return nil, err
			}
			policyInput.ChiefComplaint = &complaint
		}
		if policyInput.ChiefComplaint == nil {
			policyInput.ChiefComplaint = opts.PolicyComplaint
		}
		day := in.Day
		if day == "" {
			day = local.Format("2006-01-02")
		}
		if err := s.requirePatientBooking(ctx, tx, in.PatientID, day, opts.ExcludeAppointmentID, opts.WalkIn); err != nil {
			return nil, err
		}
		if opts.BlockPendingRequest {
			policy, err := registrationPolicy(ctx, tx)
			if err != nil {
				return nil, err
			}
			if !policy.AllowMultipleSameDayBookings {
				root, err := canonicalPatient(ctx, tx, in.PatientID)
				if err != nil {
					return nil, err
				}
				if err := requireNoPendingRequestOnDay(ctx, tx, root, day, ""); err != nil {
					return nil, err
				}
			}
		}
		// Only booking edits pass an excluded appointment: the booking already
		// exists. An approved guardian request was received before any stop.
		if err := s.requireReservationPolicy(ctx, tx, policyInput, day, opts.WalkIn, opts.ExcludeAppointmentID != "" || opts.RequestApproval); err != nil {
			return nil, err
		}
	}
	capacity := bookingCapacity{}
	if !staffRegistration {
		if local.Minute()%5 != 0 || local.Second() != 0 || local.Nanosecond() != 0 {
			return nil, core.E("slot_grid", 400)
		}
		if !slices.ContainsFunc(workingPeriods(c, local), func(p workingPeriod) bool { return p.fits(start, end) }) {
			return nil, core.E("clinic_closed", 409)
		}
		now := s.e.Now()
		if !opts.WalkIn && start.Before(now) {
			return nil, core.E("past_appointment", 400)
		}
		if opts.WalkIn && local.Format("2006-01-02") != now.In(loc).Format("2006-01-02") {
			return nil, core.E("walkin_same_day_required", 400)
		}
		reservations, err := rows(ctx, tx, "SELECT id,patient_id,start_at,end_at FROM appointments WHERE id<>? AND status<>'cancelled' AND substr(end_at,1,19)>=substr(?,1,19)", opts.ExcludeAppointmentID, core.Time(minTime(start, now)))
		if err != nil {
			return nil, err
		}
		for _, res := range reservations {
			aStart, err := timeValue(res["startAt"].(string))
			if err != nil {
				return nil, err
			}
			aEnd, err := timeValue(res["endAt"].(string))
			if err != nil {
				return nil, err
			}
			if start.Before(aEnd) && end.After(aStart) {
				return nil, core.E("slot_unavailable", 409)
			}
		}
		capacity, err = dailyCapacityExcluding(ctx, tx, c, local, in.VisitType, in.Priority, opts.ExcludeAppointmentID)
		if err != nil {
			return nil, err
		}
		if capacity.reached() && !in.CapacityOverride {
			return nil, core.E("daily_visit_limit", 409)
		}
		if a.Portal == "guardian" {
			reached, err := portalCapacityReachedExcluding(ctx, tx, c, local, in.VisitType, now, opts.ExcludeAppointmentID)
			if err != nil {
				return nil, err
			}
			if reached {
				return nil, core.E("portal_booking_limit", 409)
			}
		}
	}
	id := opts.ExcludeAppointmentID
	startValue, endValue := "", ""
	if in.Day == "" || opts.PreserveStartAt != "" {
		startValue, endValue = core.Time(start), core.Time(end)
	}
	if id == "" {
		id = core.ID()
		_, err = tx.ExecContext(ctx, "INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)", id, in.PatientID, startValue, endValue, in.VisitType, in.Priority, in.Source, in.Notes, price, a.ID, s.now())
	} else {
		_, err = tx.ExecContext(ctx, "UPDATE appointments SET start_at=?,end_at=?,visit_type=?,priority=?,source=?,notes=?,price_minor=?,version=version+1 WHERE id=?", startValue, endValue, in.VisitType, in.Priority, in.Source, in.Notes, price, id)
	}
	if err != nil {
		return nil, err
	}
	var affected []string
	if opts.CancelledEdit && in.Day != "" {
		// Editing an inactive booking changes its date without reserving a rank
		// or shifting active bookings. Only explicit restoration activates it.
		_, err = tx.ExecContext(ctx, `INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) VALUES(?,?,1,0) ON CONFLICT(appointment_id) DO UPDATE SET booking_day=excluded.booking_day,active=0`, id, in.Day)
	} else {
		affected, err = s.setBookingPosition(ctx, tx, id, in.Day, in.BookingOrder)
	}
	if err != nil {
		return nil, err
	}
	if err = saveAppointmentComplaint(ctx, tx, id, in.ChiefComplaint); err != nil {
		return nil, err
	}
	if err = saveDoctorNote(ctx, tx, "appointment", id, in.DoctorNote); err != nil {
		return nil, err
	}
	if err = saveRegistrationPayment(ctx, tx, id, in.PaymentMode, in.TransferType); err != nil {
		return nil, err
	}
	if capacity.reached() {
		if err := s.history(ctx, tx, in.PatientID, map[string]any{
			"action": "booking_capacity_override", "appointmentId": id,
			"day": local.Format("2006-01-02"), "weekday": int(local.Weekday()),
			"visitType": in.VisitType, "priority": in.Priority, "confirmed": true,
			"startAt": core.Time(start), "endAt": core.Time(end), "source": in.Source,
			"dailyLimit": capacity.dailyLimit, "typeLimit": capacity.typeLimit,
			"dailyCount": capacity.dailyCount, "typeCount": capacity.typeCount,
		}); err != nil {
			return nil, err
		}
	}
	result, err := appointmentWithPosition(ctx, tx, id)
	if err == nil && len(affected) > 0 {
		result["affectedAppointmentIds"] = affected
	}
	if err == nil {
		err = addAppointmentComplaints(ctx, tx, core.ActorFrom(ctx), []map[string]any{result})
	}
	return result, err
}

type bookingCapacity struct {
	dailyLimit, typeLimit *int
	dailyCount, typeCount int
}

func (c bookingCapacity) reached() bool {
	return (c.dailyLimit != nil && c.dailyCount >= *c.dailyLimit) || (c.typeLimit != nil && c.typeCount >= *c.typeLimit)
}

func dailyCapacity(ctx context.Context, q queryer, c config.Schedule, local time.Time, visitType, priority string) (bookingCapacity, error) {
	return dailyCapacityExcluding(ctx, q, c, local, visitType, priority, "")
}
func dailyCapacityExcluding(ctx context.Context, q queryer, c config.Schedule, local time.Time, visitType, priority, exclude string) (bookingCapacity, error) {
	daily, byType := c.LimitsForDay(local.Weekday(), visitType, priority)
	out := bookingCapacity{dailyLimit: daily, typeLimit: byType}
	if daily == nil && byType == nil {
		return out, nil
	}
	day, err := clinicDay(local.Format("2006-01-02"))
	if err != nil {
		return out, err
	}
	next, err := nextClinicDay(day)
	if err != nil {
		return out, err
	}
	err = q.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(SUM(CASE WHEN a.visit_type=? THEN 1 ELSE 0 END),0) FROM appointments a"+bookingPositionJoin+" WHERE a.id<>? AND a.priority=? AND a.status<>'cancelled' AND (bp.booking_day=? OR (bp.appointment_id IS NULL AND substr(a.start_at,1,19)>=substr(?,1,19) AND substr(a.start_at,1,19)<substr(?,1,19)))", visitType, exclude, priority, local.Format("2006-01-02"), core.Time(day), core.Time(next)).Scan(&out.dailyCount, &out.typeCount)
	return out, err
}

// Staff source text is free-form. The recorded actor's immutable portal also
// identifies guardian-origin reservations, so staff bookings cannot consume
// the portal quota just by using the word "guardian" as their source.
const portalBookingOrigin = "source='guardian' AND EXISTS (SELECT 1 FROM users WHERE users.id=appointments.actor_id AND users.portal='guardian')"

func portalCapacityReached(ctx context.Context, q queryer, c config.Schedule, local time.Time, visitType string, now time.Time) (bool, error) {
	return portalCapacityReachedExcluding(ctx, q, c, local, visitType, now, "")
}
func portalCapacityReachedExcluding(ctx context.Context, q queryer, c config.Schedule, local time.Time, visitType string, now time.Time, exclude string) (bool, error) {
	limits := c.PortalLimits
	if limits == nil {
		return false, nil
	}
	var byType *int
	for _, item := range limits.VisitTypes {
		if item.VisitType == visitType {
			byType = item.Daily
			break
		}
	}
	if limits.Daily != nil || byType != nil {
		day, err := clinicDay(local.Format("2006-01-02"))
		if err != nil {
			return false, err
		}
		var dailyCount, typeCount int
		next, err := nextClinicDay(day)
		if err != nil {
			return false, err
		}
		err = q.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(SUM(CASE WHEN visit_type=? THEN 1 ELSE 0 END),0) FROM appointments WHERE id<>? AND "+portalBookingOrigin+" AND status<>'cancelled' AND (EXISTS(SELECT 1 FROM appointment_booking_positions bp WHERE bp.appointment_id=appointments.id AND bp.booking_day=?) OR (start_at<>'' AND substr(start_at,1,19)>=substr(?,1,19) AND substr(start_at,1,19)<substr(?,1,19)))", visitType, exclude, local.Format("2006-01-02"), core.Time(day), core.Time(next)).Scan(&dailyCount, &typeCount)
		if err != nil {
			return false, err
		}
		if (limits.Daily != nil && dailyCount >= *limits.Daily) || (byType != nil && typeCount >= *byType) {
			return true, nil
		}
	}
	if limits.Total != nil {
		var totalCount int
		err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM appointments WHERE id<>? AND "+portalBookingOrigin+" AND status<>'cancelled' AND (substr(end_at,1,19)>substr(?,1,19) OR EXISTS(SELECT 1 FROM appointment_booking_positions bp WHERE bp.appointment_id=appointments.id AND bp.booking_day>=?))", exclude, core.Time(now), now.In(local.Location()).Format("2006-01-02")).Scan(&totalCount)
		if err != nil {
			return false, err
		}
		return totalCount >= *limits.Total, nil
	}
	return false, nil
}
func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}
func (s *Service) book(w http.ResponseWriter, r *http.Request) {
	if core.ActorFrom(r.Context()).Portal == "guardian" {
		core.Fail(w, r, core.E("booking_review_required", 409))
		return
	}
	var in appointmentInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "appointment.book", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		followup, err := followupBookingSource(r.Context(), tx, in)
		if err != nil {
			return nil, err
		}
		action := holidays.ReceptionBooking
		if followup != nil {
			action = holidays.FollowupBooking
		}
		appointment, err := s.reserveTx(r.Context(), tx, core.ActorFrom(r.Context()), in, reservationOptions{HolidayAction: action, BlockPendingRequest: true})
		if err != nil {
			return nil, err
		}
		if followup != nil {
			_, err = tx.ExecContext(r.Context(), `INSERT INTO appointment_followup_requests(appointment_id,root_record_id,record_id,record_version,requested_date,visit_type,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?)`, appointment["id"], followup["rootRecordId"], in.FollowupRecordID, in.FollowupRecordVersion, followup["requestedDate"], followup["visitType"], core.ActorFrom(r.Context()).ID, s.now())
		}
		return appointment, err
	})
}
func (s *Service) appointments(w http.ResponseWriter, r *http.Request) {
	if core.ActorFrom(r.Context()).Portal == "staff" && receptionAppointmentQuery(r) {
		s.receptionAppointments(w, r)
		return
	}
	where, args := "1=1", []any{}
	a := core.ActorFrom(r.Context())
	if a.Portal == "guardian" {
		where = "a.patient_id IN (SELECT patient_id FROM bindings WHERE guardian_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')"
		args = append(args, a.ID)
		if r.URL.Query().Get("bookingsOnly") == "true" {
			// Direct registration also creates a staff appointment row. Older
			// direct registrations used walk-in before storing an explicit origin.
			where += ` AND a.status<>'cancelled'
 AND NOT EXISTS (SELECT 1 FROM visits v LEFT JOIN visit_registration_origins o ON o.visit_id=v.id
  WHERE v.appointment_id=a.id AND (o.origin='direct' OR (o.visit_id IS NULL AND a.source='walk-in'
   AND NOT EXISTS (SELECT 1 FROM commands c WHERE c.actor_id=a.actor_id AND c.resource=a.patient_id
    AND c.action='appointment.book' AND json_extract(c.response,'$.id')=a.id))))
 AND (EXISTS (SELECT 1 FROM users creator WHERE creator.id=a.actor_id AND creator.portal='staff')
  OR EXISTS (SELECT 1 FROM booking_requests r WHERE r.appointment_id=a.id AND r.patient_id=a.patient_id
   AND r.guardian_id=a.actor_id AND r.status='approved'))`
		}
	}
	if patient := r.URL.Query().Get("patientId"); patient != "" {
		if a.Portal == "guardian" {
			if err := bound(r.Context(), s.e.DB, a, patient); err != nil {
				core.Fail(w, r, err)
				return
			}
		}
		if a.Portal == "staff" {
			root, err := canonicalPatient(r.Context(), s.e.DB, patient)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			patient = root
			where += " AND a.patient_id IN " + staffPatientFamily
		} else {
			where += " AND a.patient_id=?"
		}
		args = append(args, patient)
	}
	if day := r.URL.Query().Get("day"); day != "" {
		start, err := clinicDay(day)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		next, err := nextClinicDay(start)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		where += " AND (bp.booking_day=? OR (bp.appointment_id IS NULL AND substr(a.start_at,1,19)>=substr(?,1,19) AND substr(a.start_at,1,19)<substr(?,1,19)))"
		args = append(args, day, core.Time(start), core.Time(next))
	}
	// A closed attended visit (finished, or closed by a workday rollover) has
	// left the waiting list but still holds its booking day for the patient.
	visitClosed := `(EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id)
 AND NOT EXISTS(SELECT 1 FROM visits v WHERE v.appointment_id=a.id AND ` + core.OpenVisitSQL("v") + `)) AS visit_closed`
	out, err := pageRows(w, r, s.e.DB, "SELECT a.*,"+bookingPositionFields+",p.name AS patient_name,"+patientNumberFields+","+visitClosed+" FROM appointments a JOIN patients p ON p.id=a.patient_id"+bookingPositionJoin+" WHERE "+where+" ORDER BY a.created_at DESC,a.id DESC", args...)
	if err == nil {
		err = addAppointmentDoctorNotes(r.Context(), s.e.DB, a, out)
	}
	if err == nil {
		err = addAppointmentComplaints(r.Context(), s.e.DB, a, out)
	}
	if err == nil {
		err = addPatientNationalIDs(r.Context(), s.e.DB, a, out)
	}
	if err == nil && a.Portal == "guardian" && r.URL.Query().Get("includeTestResults") == "true" {
		err = addGuardianAppointmentRequestDetails(r.Context(), s.e.DB, a.ID, out)
	}
	if a.Portal == "guardian" {
		for _, x := range out {
			delete(x, "actorId")
			delete(x, "cancelledReason")
			delete(x, "visitClosed")
		}
	}
	core.Handle(w, r, out, err)
}
func (s *Service) slots(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	day, err := clinicDay(r.URL.Query().Get("day"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	c, err := schedule(ctx, s.e.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	priority := r.URL.Query().Get("priority")
	if priority == "" {
		priority = "normal"
	}
	kind := r.URL.Query().Get("visitType")
	_, duration, price, err := visitPrice(c, kind, priority)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	periods := workingPeriods(c, day)
	out := []map[string]any{}
	if len(periods) == 0 {
		core.Reply(w, 200, out)
		return
	}
	capacity, err := dailyCapacity(ctx, s.e.DB, c, day, kind, priority)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if capacity.reached() && core.ActorFrom(ctx).Portal == "guardian" {
		core.Reply(w, 200, out)
		return
	}
	if core.ActorFrom(ctx).Portal == "guardian" {
		reached, err := portalCapacityReached(ctx, s.e.DB, c, day, kind, s.e.Now())
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if reached {
			core.Reply(w, 200, out)
			return
		}
	}
	reserved, err := rows(ctx, s.e.DB, "SELECT start_at,end_at FROM appointments WHERE status<>'cancelled' AND substr(end_at,1,19)>=substr(?,1,19) AND substr(start_at,1,19)<substr(?,1,19)", core.Time(periods[0].open), core.Time(periods[len(periods)-1].close))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, period := range periods {
		first := period.open.Add(time.Duration((5-period.open.Minute()%5)%5) * time.Minute)
		for t := first; !t.Add(time.Duration(duration) * time.Minute).After(period.close); t = t.Add(5 * time.Minute) {
			if t.Before(s.e.Now()) {
				continue
			}
			end := t.Add(time.Duration(duration) * time.Minute)
			available := true
			for _, v := range reserved {
				a, err := timeValue(v["startAt"].(string))
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				b, err := timeValue(v["endAt"].(string))
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				if t.Before(b) && end.After(a) {
					available = false
					break
				}
			}
			if available {
				slot := map[string]any{"startAt": core.Time(t), "endAt": core.Time(end), "priceMinor": price, "visitType": kind, "priority": priority}
				if capacity.reached() {
					slot["capacityReached"] = true
				}
				out = append(out, slot)
			}
		}
	}
	core.Reply(w, 200, out)
}
func (s *Service) cancelAppointment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64  `json:"version"`
		Reason  string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "appointment.cancel", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if err := core.Version(tx, ctx, "appointments", id, in.Version); err != nil {
			return nil, err
		}
		var patient, status string
		var arrived sql.NullString
		err := tx.QueryRowContext(ctx, "SELECT patient_id,status,arrived_at FROM appointments WHERE id=?", id).Scan(&patient, &status, &arrived)
		if err != nil {
			return nil, err
		}
		a := core.ActorFrom(ctx)
		if a.Portal == "guardian" {
			if err = bound(ctx, tx, a, patient); err != nil {
				return nil, err
			}
		}
		var n int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE appointment_id=?", id).Scan(&n); err != nil {
			return nil, err
		}
		if status != "scheduled" || arrived.Valid || n > 0 {
			return nil, core.E("attendance_cancel_required", 409)
		}
		if _, err = tx.ExecContext(ctx, "UPDATE appointments SET status='cancelled',cancelled_reason=?,version=version+1 WHERE id=?", in.Reason, id); err != nil {
			return nil, err
		}
		if err = s.deactivateBookingPosition(ctx, tx, id); err != nil {
			return nil, err
		}
		if err = clinic.New(s.e).ReleaseAppointmentAdvancesTx(ctx, tx, id, in.Reason); err != nil {
			return nil, err
		}
		return appointmentWithPosition(ctx, tx, id)
	})
}
func (s *Service) noShow(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64  `json:"version"`
		Reason  string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "appointment.no_show", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "appointments", id, in.Version); err != nil {
			return nil, err
		}
		var status string
		var arrived sql.NullString
		if err := tx.QueryRowContext(ctx, "SELECT status,arrived_at FROM appointments WHERE id=?", id).Scan(&status, &arrived); err != nil {
			return nil, err
		}
		if status != "scheduled" || arrived.Valid {
			return nil, core.E("no_show_grace", 409)
		}
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE appointment_id=?", id).Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("attendance_exists", 409)
		}
		if _, err := tx.ExecContext(ctx, "UPDATE appointments SET status='no_show',notes=notes||?,version=version+1 WHERE id=?", "\nNo-show: "+in.Reason, id); err != nil {
			return nil, err
		}
		return appointmentWithPosition(ctx, tx, id)
	})
}
