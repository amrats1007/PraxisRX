package operations

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/workday"
)

type BookingRequest struct {
	ID                      string `json:"id"`
	PatientID               string `json:"patientId"`
	PatientNumber           string `json:"patientNumber"`
	CanonicalPatientNumber  string `json:"canonicalPatientNumber"`
	GuardianID              string `json:"guardianId"`
	StartAt                 string `json:"startAt"`
	VisitType               string `json:"visitType"`
	Priority                string `json:"priority"`
	ChiefComplaint          string `json:"chiefComplaint"`
	Notes                   string `json:"notes"`
	Status                  string `json:"status"`
	EffectiveStatus         string `json:"effectiveStatus"`
	AppointmentID           string `json:"appointmentId,omitempty"`
	AppointmentStatus       string `json:"appointmentStatus,omitempty"`
	AppointmentStartAt      string `json:"appointmentStartAt,omitempty"`
	AppointmentBookingDay   string `json:"appointmentBookingDay,omitempty"`
	AppointmentBookingOrder *int64 `json:"appointmentBookingOrder,omitempty"`
	Reason                  string `json:"reason"`
	Version                 int64  `json:"version"`
	CreatedAt               string `json:"createdAt"`
	UpdatedAt               string `json:"updatedAt"`
	PatientName             string `json:"patientName"`
	GuardianName            string `json:"guardianName"`
	// DayOnly requests name a clinic day; staff choose the time when booking.
	// StartAt then holds the end of that clinic day, when the request lapses.
	DayOnly bool `json:"dayOnly"`
	// TestResults are external results the guardian reported with the request.
	TestResults []BookingExternalResult `json:"testResults"`
}

type bookingRequestInput struct {
	PatientID      string                       `json:"patientId"`
	Day            string                       `json:"day"`
	VisitType      string                       `json:"visitType"`
	Priority       string                       `json:"priority"`
	ChiefComplaint string                       `json:"chiefComplaint"`
	Notes          string                       `json:"notes"`
	TestResults    []bookingExternalResultInput `json:"testResults,omitempty"`
}
type bookingRequestDecisionInput struct {
	DoctorNote   *string `json:"doctorNote,omitempty"`
	PaymentMode  *string `json:"paymentMode,omitempty"`
	TransferType string  `json:"transferType,omitempty"`
	Version      int64   `json:"version"`
	StartAt      string  `json:"startAt,omitempty"`
	// Day books the approval by daily position instead of a clock time.
	Day    string `json:"day,omitempty"`
	Reason string `json:"reason"`
	// Approval books the request through the same booking form reception
	// uses for other visits, so staff may adjust what the guardian asked for.
	// Absent values keep the guardian's request.
	VisitType      string  `json:"visitType,omitempty"`
	Priority       string  `json:"priority,omitempty"`
	Notes          *string `json:"notes,omitempty"`
	ChiefComplaint *string `json:"chiefComplaint,omitempty"`
}

// adjusted reports whether a decision carries booking details, which only an
// approval may.
func (in bookingRequestDecisionInput) adjusted() bool {
	return in.StartAt != "" || in.Day != "" || in.DoctorNote != nil || in.PaymentMode != nil || in.TransferType != "" || in.VisitType != "" || in.Priority != "" || in.Notes != nil || in.ChiefComplaint != nil
}

// Version-one history preserves the immutable original identity. Reads and
// commands never reinterpret a retained source as the canonical target.
const bookingRequestFrom = ` FROM booking_requests r JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
 JOIN patients p ON p.id=r.patient_id JOIN users g ON g.id=r.guardian_id LEFT JOIN appointments a ON a.id=r.appointment_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id`
const bookingRequestSelect = `SELECT r.id,r.patient_id,r.guardian_id,r.start_at,r.visit_type,r.priority,r.chief_complaint,r.notes,r.status,coalesce(r.appointment_id,''),r.reason,r.version,r.created_at,r.updated_at,p.name,g.name,coalesce(a.status,''),coalesce(a.start_at,''),coalesce(bp.booking_day,''),bp.booking_order,r.day_only,` + patientNumberFields + bookingRequestFrom

// expiry comes from bookingRequestExpiry: a pending request whose start_at is
// before it has lapsed.
func scanBookingRequest(scanner interface{ Scan(...any) error }, expiry time.Time, expirePending bool) (BookingRequest, error) {
	var row BookingRequest
	var canonicalNumber sql.NullString
	var order sql.NullInt64
	err := scanner.Scan(&row.ID, &row.PatientID, &row.GuardianID, &row.StartAt, &row.VisitType, &row.Priority, &row.ChiefComplaint, &row.Notes, &row.Status, &row.AppointmentID, &row.Reason, &row.Version, &row.CreatedAt, &row.UpdatedAt, &row.PatientName, &row.GuardianName, &row.AppointmentStatus, &row.AppointmentStartAt, &row.AppointmentBookingDay, &order, &row.DayOnly, &row.PatientNumber, &canonicalNumber)
	if errors.Is(err, sql.ErrNoRows) {
		return row, core.E("not_found", 404)
	}
	if err != nil {
		return row, err
	}
	row.CanonicalPatientNumber = canonicalNumber.String
	if order.Valid {
		row.AppointmentBookingOrder = &order.Int64
	}
	row.EffectiveStatus = row.Status
	if expirePending && row.Status == "pending" {
		start, err := timeValue(row.StartAt)
		if err != nil {
			return row, err
		}
		if start.Before(expiry) {
			row.EffectiveStatus = "expired"
		}
	}
	return row, nil
}

// bookingRequestExpiry returns the instant before which a pending request's
// start_at means it has lapsed. With automatic visit closure active, a request
// lapses when its day's visits close: once the active visit day has moved past
// the request's day. start_at always lies on the request's Cairo civil day, so
// the cutoff is the first instant of the active visit day. Without automatic
// closure, a request lapses at its stored time (the end of clinic hours).
// Reads reconcile the workday before opening their transaction; commands do so
// under the engine's write lock.
func (s *Service) bookingRequestExpiry(ctx context.Context, q queryer, now time.Time) (time.Time, error) {
	w, err := core.ReadWorkday(ctx, q, now)
	if err != nil {
		return time.Time{}, err
	}
	if w != nil {
		return clinicDay(w.Day)
	}
	// Requested times are validated to the whole five-minute grid and stored
	// in canonical UTC. Ceil a fractional current second for a strict-before
	// SQL filter: exact requested start remains pending; even one nanosecond
	// later is expired.
	cutoff := now.Truncate(time.Second)
	if now.Nanosecond() != 0 {
		cutoff = cutoff.Add(time.Second)
	}
	return cutoff, nil
}

func (s *Service) bookingRequest(ctx context.Context, q queryer, id string, now time.Time) (BookingRequest, error) {
	expiry, err := s.bookingRequestExpiry(ctx, q, now)
	if err != nil {
		return BookingRequest{}, err
	}
	row, err := scanBookingRequest(q.QueryRowContext(ctx, bookingRequestSelect+" WHERE r.id=?", id), expiry, core.ActorFrom(ctx).Portal != "staff")
	if err != nil {
		return row, err
	}
	rows := []BookingRequest{row}
	err = loadBookingExternalResults(ctx, q, rows)
	return rows[0], err
}

func (s *Service) bookingRequestRoutes(m *http.ServeMux, mw core.Middleware) {
	for _, portal := range []string{"staff", "guardian"} {
		permission := "appointments.review"
		if portal == "guardian" {
			permission = ""
		}
		s.route(m, mw, "GET", portal+"/booking-requests", permission, s.bookingRequests)
		s.route(m, mw, "GET", portal+"/booking-requests/{id}", permission, s.bookingRequestDetail)
	}
	// Staff complete a pending request by booking it. Only the guardian who
	// sent a request may withdraw it; staff neither reject nor cancel requests.
	s.route(m, mw, "GET", "guardian/booking-rules", "", s.guardianBookingRules)
	s.route(m, mw, "POST", "guardian/booking-requests", "", s.createBookingRequest)
	s.route(m, mw, "PATCH", "guardian/booking-requests/{id}", "", s.updateBookingRequest)
	s.route(m, mw, "POST", "guardian/booking-requests/{id}/cancel", "", s.decideBookingRequest("cancelled"))
	s.route(m, mw, "POST", "staff/booking-requests/{id}/approve", "appointments.review", s.decideBookingRequest("approved"))
}

// guardianBookingRules tells the guardian booking form which clinic rules
// apply to a new request, so it can say so before the guardian sends one.
// Only the rules a guardian request is checked against are shared; the
// create command still enforces every rule on its own.
func (s *Service) guardianBookingRules(w http.ResponseWriter, r *http.Request) {
	p, err := registrationPolicy(r.Context(), s.e.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	categories, err := bookingResultCategories(r.Context(), s.e.DB)
	core.Handle(w, r, map[string]any{
		"requestsDisabled":        p.DisableGuardianRequests || p.DisableBooking,
		"sameDayDisabled":         p.DisableSameDayBooking,
		"urgentDisabled":          p.DisableUrgent,
		"complaintRequired":       p.RequireBookingComplaint,
		"minAdvanceDays":          p.MinAdvanceDays,
		"maxAdvanceDays":          p.MaxAdvanceDays,
		"multipleSameDayAllowed":  p.AllowMultipleSameDayBookings,
		"investigationCategories": categories,
	}, err)
}

func (s *Service) bookingRequestReadTx(r *http.Request) (*sql.Tx, error) {
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	actor := core.ActorFrom(r.Context())
	if actor.Portal == "staff" {
		current, readErr := receptionStoredActor(r.Context(), tx, actor.ID)
		if readErr != nil {
			err = readErr
		} else if !sharedBookingRead(actor, current) {
			err = core.E("forbidden", 403)
		}
	} else if actor.Portal == "guardian" {
		err = s.bookingGuardianAccountAuthority(r.Context(), tx, actor.ID)
	} else {
		err = core.E("forbidden", 403)
	}
	if err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func (s *Service) bookingRequests(w http.ResponseWriter, r *http.Request) {
	// Expiry follows the active visit day; reconcile it before reading.
	if err := s.e.SyncWorkday(r.Context()); err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.bookingRequestReadTx(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	actor := core.ActorFrom(r.Context())
	where, args := "1=1", []any{}
	if actor.Portal == "guardian" {
		where = `r.guardian_id=? AND EXISTS(SELECT 1 FROM bindings b WHERE b.patient_id=r.patient_id AND b.guardian_id=r.guardian_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'')`
		args = append(args, actor.ID)
	}
	if patient := r.URL.Query().Get("patientId"); patient != "" {
		if actor.Portal == "guardian" {
			if err = bound(r.Context(), tx, actor, patient); err != nil {
				core.Fail(w, r, err)
				return
			}
			where += " AND r.patient_id=?"
		} else {
			root, err := canonicalPatient(r.Context(), tx, patient)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			patient = root
			where += " AND r.patient_id IN " + staffPatientFamily
		}
		args = append(args, patient)
	}
	if day := r.URL.Query().Get("day"); day != "" {
		start, parseErr := clinicDay(day)
		if parseErr != nil {
			core.Fail(w, r, parseErr)
			return
		}
		end, parseErr := nextClinicDay(start)
		if parseErr != nil {
			core.Fail(w, r, parseErr)
			return
		}
		where += " AND r.start_at>=? AND r.start_at<?"
		args = append(args, core.Time(start), core.Time(end))
	}
	expiry, err := s.bookingRequestExpiry(r.Context(), tx, s.e.Now())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	// Filtering happens BEFORE limit/offset, without floating dates.
	status := r.URL.Query().Get("status")
	history := actor.Portal == "guardian" && status == "history"
	if history {
		where += " AND (r.status<>'pending' OR r.start_at<?)"
		args = append(args, core.Time(expiry))
	} else if status != "" && status != "all" {
		switch status {
		case "pending", "approved", "rejected", "cancelled", "expired":
		default:
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		if actor.Portal == "staff" {
			where += " AND r.status=?"
			args = append(args, status)
		} else {
			where += " AND CASE WHEN r.status='pending' AND r.start_at<? THEN 'expired' ELSE r.status END=?"
			args = append(args, core.Time(expiry), status)
		}
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	var total int
	if history {
		err = tx.QueryRowContext(r.Context(), "SELECT COUNT(*)"+bookingRequestFrom+" WHERE "+where, args...).Scan(&total)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	args = append(args, limit+1, offset)
	orderBy := "r.start_at,r.id"
	if history {
		orderBy = "r.start_at DESC,r.id DESC"
	}
	cursor, err := tx.QueryContext(r.Context(), bookingRequestSelect+" WHERE "+where+" ORDER BY "+orderBy+" LIMIT ? OFFSET ?", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []BookingRequest{}
	for cursor.Next() {
		row, scanErr := scanBookingRequest(cursor, expiry, actor.Portal != "staff")
		if scanErr != nil {
			cursor.Close()
			core.Fail(w, r, scanErr)
			return
		}
		out = append(out, row)
	}
	err = cursor.Err()
	cursor.Close()
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	if err == nil {
		err = loadBookingExternalResults(r.Context(), tx, out)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.SetPageHeaders(w, limit, offset, more)
	if history {
		core.Handle(w, r, map[string]any{"requests": out, "total": total}, nil)
		return
	}
	core.Handle(w, r, out, nil)
}

func (s *Service) bookingRequestDetail(w http.ResponseWriter, r *http.Request) {
	if err := s.e.SyncWorkday(r.Context()); err != nil {
		core.Fail(w, r, err)
		return
	}
	tx, err := s.bookingRequestReadTx(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	row, err := s.bookingRequest(r.Context(), tx, r.PathValue("id"), s.e.Now())
	actor := core.ActorFrom(r.Context())
	if err == nil && actor.Portal == "guardian" {
		if row.GuardianID != actor.ID {
			err = core.E("not_found", 404)
		} else {
			err = bound(r.Context(), tx, actor, row.PatientID)
		}
	}
	if err == nil {
		err = tx.Commit()
	}
	core.Handle(w, r, row, err)
}

// A guardian asks for a clinic day, not a time: the clinic team books the
// time when it completes the request. Requests for today must arrive before
// opening. The requested day must be a working day that allows guardian requests.
// The returned instant is the end of that clinic day, when the request lapses.
func (s *Service) validateBookingRequest(ctx context.Context, tx *sql.Tx, in bookingRequestInput, keepDay bool) (time.Time, error) {
	if !req(in.PatientID) || len(in.PatientID) > 200 || len(in.Day) > 10 || len(in.VisitType) > 100 || len(in.Notes) > 10000 || len(in.ChiefComplaint) > 10000 {
		return time.Time{}, core.E("invalid_input", 400)
	}
	location := workday.Location()
	day, err := time.ParseInLocation("2006-01-02", in.Day, location)
	if err != nil || day.Format("2006-01-02") != in.Day {
		return time.Time{}, core.E("invalid_input", 400)
	}
	now := s.operationTime(tx)
	today := now.In(location).Format("2006-01-02")
	if in.Day < today {
		return time.Time{}, core.E("past_appointment", 400)
	}
	config, err := schedule(ctx, tx)
	if err != nil {
		return time.Time{}, err
	}
	_, duration, _, err := visitPrice(config, in.VisitType, in.Priority)
	if err != nil {
		return time.Time{}, err
	}
	periods := workingPeriods(config, day)
	if !slices.ContainsFunc(periods, func(p workingPeriod) bool {
		return p.fits(p.open, p.open.Add(time.Duration(duration)*time.Minute))
	}) {
		return time.Time{}, core.E("clinic_closed", 409)
	}
	if !keepDay && in.Day == today && !now.Before(periods[0].open) {
		return time.Time{}, core.E("guardian_booking_cutoff", 409)
	}
	result, err := s.holidayCivilDayResult(ctx, tx, config, in.Day)
	if err != nil {
		return time.Time{}, err
	}
	if result.Holiday && !result.Allowed[holidays.GuardianRequest] {
		return time.Time{}, holidayDenial(ctx, holidays.GuardianRequest, result)
	}
	// No interval, quota consumption, appointment, visit or charge is created.
	// All current capacity/price/duration/origin checks run at approval.
	return periods[len(periods)-1].close, nil
}

// A guardian request still waiting for review holds its clinic day for the
// patient: neither a second request nor a reception booking may be added on
// it until the clinic approves, rejects or the guardian cancels the request.
// root is the canonical patient; the whole merged family is checked.
func requireNoPendingRequestOnDay(ctx context.Context, tx *sql.Tx, root, day, except string) error {
	rows, err := tx.QueryContext(ctx, `SELECT start_at FROM booking_requests WHERE status='pending' AND id<>? AND patient_id IN `+staffPatientFamily, except, root)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var start string
		if err := rows.Scan(&start); err != nil {
			return err
		}
		at, err := timeValue(start)
		if err != nil {
			return err
		}
		if at.In(workday.Location()).Format("2006-01-02") == day {
			return core.E("patient_booking_request_same_day", 409)
		}
	}
	return rows.Err()
}

// A patient gets one pending request per clinic day, and none on a day that
// already holds a confirmed booking: either would only duplicate it.
// Runs inside the create command transaction, so concurrent requests serialize.
func requireNoPendingRequestSameDay(ctx context.Context, tx *sql.Tx, patient, day, except string) error {
	root, err := canonicalPatient(ctx, tx, patient)
	if err != nil {
		return err
	}
	if err = requireNoPendingRequestOnDay(ctx, tx, root, day, except); err != nil {
		return err
	}
	// A confirmed (non-cancelled) booking on that day already covers the patient.
	bookings, err := tx.QueryContext(ctx, `SELECT COALESCE(bp.booking_day,''),a.start_at
 FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id
 WHERE a.patient_id IN `+staffPatientFamily+` AND a.status<>'cancelled'`, root)
	if err != nil {
		return err
	}
	defer bookings.Close()
	for bookings.Next() {
		var savedDay, start string
		if err := bookings.Scan(&savedDay, &start); err != nil {
			return err
		}
		savedDay, err = appointmentCivilDay(savedDay, start)
		if err != nil {
			return err
		}
		if savedDay == day {
			return core.E("patient_booking_same_day", 409)
		}
	}
	return bookings.Err()
}

func (s *Service) bookingRequestHistory(ctx context.Context, tx *sql.Tx, id, actor string) error {
	result, err := tx.ExecContext(ctx, `INSERT INTO booking_request_history(id,request_id,version,patient_id,guardian_id,status,appointment_id,reason,actor_id,created_at)
 SELECT ?,id,version,patient_id,guardian_id,status,appointment_id,reason,?,? FROM booking_requests WHERE id=?`, core.ID(), actor, s.now(), id)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count != 1 {
		return core.E("not_found", 404)
	}
	return nil
}

func (s *Service) createBookingRequest(w http.ResponseWriter, r *http.Request) {
	var in bookingRequestInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	actor := core.ActorFrom(r.Context())
	if len(in.TestResults) > maxBookingExternalResults {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	s.bookingRequestCommand(w, r, "booking_request.create", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		start, err := s.validateBookingRequest(r.Context(), tx, in, false)
		if err != nil {
			return nil, err
		}
		results, err := cleanBookingExternalResults(r.Context(), tx, in.TestResults, s.operationTime(tx).In(workday.Location()).Format("2006-01-02"), nil)
		if err != nil {
			return nil, err
		}
		policy, err := registrationPolicy(r.Context(), tx)
		if err != nil {
			return nil, err
		}
		if policy.DisableGuardianRequests {
			return nil, core.E("registration_action_disabled", 409)
		}
		if err = s.requireGuardianReservationPolicy(r.Context(), tx, appointmentInput{PatientID: in.PatientID, Priority: in.Priority, ChiefComplaint: &in.ChiefComplaint}, start.In(workday.Location()).Format("2006-01-02")); err != nil {
			return nil, err
		}
		if !policy.AllowMultipleSameDayBookings {
			if err = requireNoPendingRequestSameDay(r.Context(), tx, in.PatientID, in.Day, ""); err != nil {
				return nil, err
			}
		}
		id := core.ID()
		stamp := s.now()
		_, err = tx.ExecContext(r.Context(), `INSERT INTO booking_requests(id,patient_id,guardian_id,start_at,visit_type,priority,chief_complaint,notes,created_at,updated_at,day_only) VALUES(?,?,?,?,?,?,?,?,?,?,1)`, id, in.PatientID, actor.ID, core.Time(start), in.VisitType, in.Priority, in.ChiefComplaint, in.Notes, stamp, stamp)
		if err != nil {
			return nil, err
		}
		if err = saveBookingExternalResults(r.Context(), tx, id, in.PatientID, actor.ID, stamp, results); err != nil {
			return nil, err
		}
		if err = s.bookingRequestHistory(r.Context(), tx, id, actor.ID); err != nil {
			return nil, err
		}
		return s.bookingRequest(r.Context(), tx, id, s.e.Now())
	})
}

func (s *Service) decideBookingRequest(target string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in bookingRequestDecisionInput
		if err := core.Decode(r, &in); err != nil {
			core.Fail(w, r, err)
			return
		}
		actor := core.ActorFrom(r.Context())
		// Staff approvals carry no mandatory reason; a guardian's own
		// cancellation still states one.
		if in.Version < 1 || len(in.Reason) > 10000 || len(in.StartAt) > 100 || len(in.Day) > 100 || in.Day != "" && in.StartAt != "" || len(in.VisitType) > 100 || len(in.Priority) > 100 || in.Notes != nil && len(*in.Notes) > 10000 || in.ChiefComplaint != nil && len(*in.ChiefComplaint) > 10000 || target != "approved" && (in.adjusted() || !req(in.Reason)) {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		id := r.PathValue("id")
		action := map[string]string{"approved": "booking_request.approve", "cancelled": "booking_request.cancel"}[target]
		s.bookingRequestCommand(w, r, action, id, in, func(tx *sql.Tx) (any, error) {
			request, err := s.bookingRequest(r.Context(), tx, id, s.e.Now())
			if err != nil {
				return nil, err
			}
			if request.Version != in.Version {
				return nil, core.E("conflict", 409)
			}
			if request.Status != "pending" {
				return nil, core.E("booking_request_not_pending", 409)
			}
			outcome := target
			var appointment any
			appointmentID := ""
			if request.EffectiveStatus == "expired" && actor.Portal != "staff" {
				outcome = "expired"
			} else if target == "approved" {
				start := request.StartAt
				if in.Day != "" {
					// Staff book the request by daily position, as reception
					// bookings are; the guardian's agreement to another day is
					// confirmed in the review dialog.
					start = ""
				} else if request.DayOnly && in.StartAt == "" {
					// The guardian asked for a day; staff choose the time.
					return nil, core.E("booking_time_required", 400)
				}
				if in.StartAt != "" {
					alternative, parseErr := timeValue(in.StartAt)
					if parseErr != nil {
						return nil, parseErr
					}
					original, parseErr := timeValue(request.StartAt)
					if parseErr != nil {
						return nil, parseErr
					}
					// For a day request any time on that day is the request;
					// only another day is an alternative needing a reason.
					changed := !alternative.Equal(original)
					if request.DayOnly {
						location := workday.Location()
						changed = alternative.In(location).Format("2006-01-02") != original.In(location).Format("2006-01-02")
					}
					if changed && !req(in.Reason) {
						return nil, core.E("reason_required", 400)
					}
					start = in.StartAt
				}
				visitType, priority := request.VisitType, request.Priority
				notes := ""
				if in.VisitType != "" {
					visitType = in.VisitType
				}
				if in.Priority != "" {
					priority = in.Priority
				}
				if in.Notes != nil {
					notes = *in.Notes
				}
				// An explicit complaint is a staff intake write; without one the
				// guardian's submitted complaint still carries to attendance.
				policyComplaint := &request.ChiefComplaint
				if in.ChiefComplaint != nil {
					policyComplaint = in.ChiefComplaint
				}
				origin := core.Actor{ID: request.GuardianID, Portal: "guardian"}
				ap, reserveErr := s.reserveTx(r.Context(), tx, origin, appointmentInput{PatientID: request.PatientID, StartAt: start, Day: in.Day, VisitType: visitType, Priority: priority, Source: "guardian", Notes: notes, DoctorNote: in.DoctorNote, ChiefComplaint: in.ChiefComplaint, PaymentMode: in.PaymentMode, TransferType: in.TransferType}, reservationOptions{HolidayAction: holidays.BookingApproval, PolicyComplaint: policyComplaint, RequestApproval: true})
				if reserveErr != nil {
					return nil, reserveErr
				}
				appointment = ap
				appointmentID = ap["id"].(string)
			}
			result, err := tx.ExecContext(r.Context(), `UPDATE booking_requests SET status=?,appointment_id=?,reason=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status='pending'`, outcome, nullable(appointmentID), strings.TrimSpace(in.Reason), s.now(), id, in.Version)
			if err != nil {
				return nil, err
			}
			count, err := result.RowsAffected()
			if err != nil {
				return nil, err
			}
			if count != 1 {
				return nil, core.E("conflict", 409)
			}
			if err = s.bookingRequestHistory(r.Context(), tx, id, actor.ID); err != nil {
				return nil, err
			}
			current, err := s.bookingRequest(r.Context(), tx, id, s.e.Now())
			if err != nil {
				return nil, err
			}
			return map[string]any{"request": current, "appointment": appointment, "outcome": outcome}, nil
		})
	}
}

func sharedBookingRead(claimed, current core.Actor) bool {
	for _, permission := range strings.Split(core.ReadPermissionEntry("appointments.review"), "|") {
		if claimed.Can(permission) && current.Can(permission) {
			return true
		}
	}
	return false
}
