package operations

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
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
}

type bookingRequestInput struct {
	PatientID      string `json:"patientId"`
	StartAt        string `json:"startAt"`
	VisitType      string `json:"visitType"`
	Priority       string `json:"priority"`
	ChiefComplaint string `json:"chiefComplaint"`
	Notes          string `json:"notes"`
}
type bookingRequestDecisionInput struct {
	DoctorNote   *string `json:"doctorNote,omitempty"`
	PaymentMode  *string `json:"paymentMode,omitempty"`
	TransferType string  `json:"transferType,omitempty"`
	Version      int64   `json:"version"`
	StartAt      string  `json:"startAt,omitempty"`
	Reason       string  `json:"reason"`
}

// Version-one history preserves the immutable original identity. Reads and
// commands never reinterpret a retained source as the canonical target.
const bookingRequestSelect = `SELECT r.id,r.patient_id,r.guardian_id,r.start_at,r.visit_type,r.priority,r.chief_complaint,r.notes,r.status,coalesce(r.appointment_id,''),r.reason,r.version,r.created_at,r.updated_at,p.name,g.name,coalesce(a.status,''),coalesce(a.start_at,''),coalesce(bp.booking_day,''),bp.booking_order,` + patientNumberFields + `
 FROM booking_requests r JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
 JOIN patients p ON p.id=r.patient_id JOIN users g ON g.id=r.guardian_id LEFT JOIN appointments a ON a.id=r.appointment_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id`

func scanBookingRequest(scanner interface{ Scan(...any) error }, now time.Time, expirePending bool) (BookingRequest, error) {
	var row BookingRequest
	var canonicalNumber sql.NullString
	var order sql.NullInt64
	err := scanner.Scan(&row.ID, &row.PatientID, &row.GuardianID, &row.StartAt, &row.VisitType, &row.Priority, &row.ChiefComplaint, &row.Notes, &row.Status, &row.AppointmentID, &row.Reason, &row.Version, &row.CreatedAt, &row.UpdatedAt, &row.PatientName, &row.GuardianName, &row.AppointmentStatus, &row.AppointmentStartAt, &row.AppointmentBookingDay, &order, &row.PatientNumber, &canonicalNumber)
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
		if start.Before(now) {
			row.EffectiveStatus = "expired"
		}
	}
	return row, nil
}
func (s *Service) bookingRequest(ctx context.Context, q queryer, id string, now time.Time) (BookingRequest, error) {
	return scanBookingRequest(q.QueryRowContext(ctx, bookingRequestSelect+" WHERE r.id=?", id), now, core.ActorFrom(ctx).Portal != "staff")
}

func (s *Service) bookingRequestRoutes(m *http.ServeMux, mw core.Middleware) {
	for _, portal := range []string{"staff", "guardian"} {
		permission := "appointments.review"
		if portal == "guardian" {
			permission = ""
		}
		s.route(m, mw, "GET", portal+"/booking-requests", permission, s.bookingRequests)
		s.route(m, mw, "GET", portal+"/booking-requests/{id}", permission, s.bookingRequestDetail)
		cancelPermission := permission
		if portal == "staff" {
			cancelPermission = "appointments.delete"
		}
		s.route(m, mw, "POST", portal+"/booking-requests/{id}/cancel", cancelPermission, s.decideBookingRequest("cancelled"))
	}
	s.route(m, mw, "POST", "guardian/booking-requests", "", s.createBookingRequest)
	s.route(m, mw, "POST", "staff/booking-requests/{id}/approve", "appointments.review", s.decideBookingRequest("approved"))
	s.route(m, mw, "POST", "staff/booking-requests/{id}/reject", "appointments.review", s.decideBookingRequest("rejected"))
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

// Requested times are validated to the whole five-minute grid and stored in
// canonical UTC. Ceil a fractional current second for a strict-before SQL
// filter: exact requested start remains pending; even one nanosecond later
// is expired. Filtering happens BEFORE limit/offset, without floating dates.
func bookingRequestExpiryCutoff(now time.Time) string {
	cutoff := now.Truncate(time.Second)
	if now.Nanosecond() != 0 {
		cutoff = cutoff.Add(time.Second)
	}
	return core.Time(cutoff)
}

func (s *Service) bookingRequests(w http.ResponseWriter, r *http.Request) {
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
	now := s.e.Now()
	if status := r.URL.Query().Get("status"); status != "" && status != "all" {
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
			args = append(args, bookingRequestExpiryCutoff(now), status)
		}
	}
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	args = append(args, limit+1, offset)
	cursor, err := tx.QueryContext(r.Context(), bookingRequestSelect+" WHERE "+where+" ORDER BY r.start_at,r.id LIMIT ? OFFSET ?", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []BookingRequest{}
	for cursor.Next() {
		row, scanErr := scanBookingRequest(cursor, now, actor.Portal != "staff")
		if scanErr != nil {
			cursor.Close()
			core.Fail(w, r, scanErr)
			return
		}
		out = append(out, row)
	}
	err = cursor.Err()
	cursor.Close()
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	core.SetPageHeaders(w, limit, offset, more)
	core.Handle(w, r, out, nil)
}

func (s *Service) bookingRequestDetail(w http.ResponseWriter, r *http.Request) {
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

func (s *Service) validateBookingRequest(ctx context.Context, tx *sql.Tx, in bookingRequestInput) (time.Time, error) {
	if !req(in.PatientID) || len(in.PatientID) > 200 || len(in.StartAt) > 100 || len(in.VisitType) > 100 || len(in.Notes) > 10000 || len(in.ChiefComplaint) > 10000 {
		return time.Time{}, core.E("invalid_input", 400)
	}
	start, err := timeValue(in.StartAt)
	if err != nil {
		return start, err
	}
	if start.Before(s.e.Now()) {
		return start, core.E("past_appointment", 400)
	}
	config, err := schedule(ctx, tx)
	if err != nil {
		return start, err
	}
	_, duration, _, err := visitPrice(config, in.VisitType, in.Priority)
	if err != nil {
		return start, err
	}
	location, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return start, err
	}
	local := start.In(location)
	if local.Minute()%5 != 0 || local.Second() != 0 || local.Nanosecond() != 0 {
		return start, core.E("slot_grid", 400)
	}
	open, close, allowed := window(config, local)
	if !allowed || start.Before(open) || start.Add(time.Duration(duration)*time.Minute).After(close) {
		return start, core.E("clinic_closed", 409)
	}
	if err = s.requireHolidayInterval(ctx, tx, holidays.GuardianRequest, start, start.Add(time.Duration(duration)*time.Minute)); err != nil {
		return start, err
	}
	// No interval, quota consumption, appointment, visit or charge is created.
	// All current capacity/price/duration/origin checks run at approval.
	return start, nil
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
	s.bookingRequestCommand(w, r, "booking_request.create", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		start, err := s.validateBookingRequest(r.Context(), tx, in)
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
		if err = s.requireReservationPolicy(r.Context(), tx, appointmentInput{PatientID: in.PatientID, Priority: in.Priority, ChiefComplaint: &in.ChiefComplaint}, start.In(workday.Location()).Format("2006-01-02"), false); err != nil {
			return nil, err
		}
		id := core.ID()
		stamp := s.now()
		_, err = tx.ExecContext(r.Context(), `INSERT INTO booking_requests(id,patient_id,guardian_id,start_at,visit_type,priority,chief_complaint,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`, id, in.PatientID, actor.ID, core.Time(start), in.VisitType, in.Priority, in.ChiefComplaint, in.Notes, stamp, stamp)
		if err != nil {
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
		if in.Version < 1 || len(in.Reason) > 10000 || len(in.StartAt) > 100 || target != "approved" && (!req(in.Reason) || in.StartAt != "" || in.DoctorNote != nil) {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		id := r.PathValue("id")
		action := map[string]string{"approved": "booking_request.approve", "rejected": "booking_request.reject", "cancelled": "booking_request.cancel"}[target]
		actor := core.ActorFrom(r.Context())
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
				if in.StartAt != "" {
					alternative, parseErr := timeValue(in.StartAt)
					if parseErr != nil {
						return nil, parseErr
					}
					original, parseErr := timeValue(request.StartAt)
					if parseErr != nil {
						return nil, parseErr
					}
					if !alternative.Equal(original) && !req(in.Reason) {
						return nil, core.E("reason_required", 400)
					}
					start = in.StartAt
				}
				origin := core.Actor{ID: request.GuardianID, Portal: "guardian"}
				ap, reserveErr := s.reserveTx(r.Context(), tx, origin, appointmentInput{PatientID: request.PatientID, StartAt: start, VisitType: request.VisitType, Priority: request.Priority, Source: "guardian", Notes: request.Notes, DoctorNote: in.DoctorNote, PaymentMode: in.PaymentMode, TransferType: in.TransferType}, reservationOptions{HolidayAction: holidays.BookingApproval, PolicyComplaint: &request.ChiefComplaint})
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
