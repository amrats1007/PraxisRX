package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/measurements"
	"github.com/misktech/praxisrx/internal/workday"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

type Measurement struct {
	Value        any            `json:"value"`
	Unit         string         `json:"unit"`
	MeasuredAt   string         `json:"measuredAt"`
	Posture      string         `json:"posture,omitempty"`
	LinkedValues map[string]any `json:"linkedValues,omitempty"`
}
type visitInput struct {
	PatientID          string                 `json:"patientId"`
	AppointmentID      string                 `json:"appointmentId"`
	AppointmentVersion *int64                 `json:"appointmentVersion,omitempty"`
	VisitType          string                 `json:"visitType"`
	Priority           string                 `json:"priority"`
	SlotAt             string                 `json:"slotAt"`
	ChiefComplaint     string                 `json:"chiefComplaint"`
	DoctorNote         *string                `json:"doctorNote,omitempty"`
	Source             *string                `json:"source,omitempty"`
	Notes              *string                `json:"notes,omitempty"`
	Observations       map[string]Measurement `json:"observations"`
	PaymentMode        *string                `json:"paymentMode,omitempty"`
	TransferType       string                 `json:"transferType,omitempty"`
	// Kept for older clients and exact replays of their saved command payloads.
	LateArrivalReason string `json:"lateArrivalReason"`
	CapacityOverride  bool   `json:"capacityOverride,omitempty"`
	// EnterRoom registers the patient straight into the exam room. It is
	// accepted only in the combined workflow.
	EnterRoom bool `json:"enterRoom,omitempty"`
}

// roomEntryInput keeps the stored payload of a regular entry identical to the
// older versionInput; Direct is only present for a combined-workflow entry.
type roomEntryInput struct {
	Version int64 `json:"version"`
	Direct  bool  `json:"direct,omitempty"`
}

func (s *Service) visits(m *http.ServeMux, mw core.Middleware) {
	s.route(m, mw, "GET", "staff/reception/intake-settings", "visits.intake|clinical.create|clinical.read", s.intakeSettings)
	s.route(m, mw, "POST", "staff/visits/{id}/payment-choice", "queue.manage|visits.manage", s.visitPaymentChoice)
	s.route(m, mw, "POST", "staff/visits/{id}/registration", "queue.manage|visits.manage", s.registration)
	s.route(m, mw, "POST", "staff/visits/{id}/carry-forward", "queue.manage|visits.manage", s.carryForward)
	s.route(m, mw, "POST", "staff/visits/{id}/restore", "queue.manage|visits.manage", s.restoreVisit)
	s.route(m, mw, "POST", "staff/visits/{id}/unarrive", "queue.manage|visits.manage", s.unarriveVisit)
	s.route(m, mw, "GET", "staff/reception/visits/{id}/preparation", preparationPermission, s.preparation)

	s.route(m, mw, "GET", "staff/visits", "patients.read|clinical.read|visits.read", s.visitList)
	s.route(m, mw, "POST", "staff/visits", "queue.manage|visits.manage", s.arrive)
	s.route(m, mw, "POST", "staff/visits/{id}/observations", "visits.intake|clinical.write", s.observations)
	s.route(m, mw, "POST", "staff/visits/{id}/room-entry", "queue.manage|visits.manage", func(w http.ResponseWriter, r *http.Request) {
		var in roomEntryInput
		if err := core.Decode(r, &in); err != nil {
			core.Fail(w, r, err)
			return
		}
		v, err := s.roomEntry(r.Context(), core.ActorFrom(r.Context()), core.Key(r), r.PathValue("id"), in.Version, in.Direct)
		handleOperationCommandResult(w, r, "visit.room_entry", v, err)
	})
	s.route(m, mw, "POST", "staff/visits/{id}/room-exit", "queue.manage|visits.manage", func(w http.ResponseWriter, r *http.Request) {
		var in roomExitInput
		if err := core.Decode(r, &in); err != nil {
			core.Fail(w, r, err)
			return
		}
		v, err := s.RoomExit(r.Context(), core.ActorFrom(r.Context()), core.Key(r), r.PathValue("id"), in.Version, in.Status)
		handleOperationCommandResult(w, r, "visit.room_exit", v, err)
	})
	s.route(m, mw, "POST", "staff/visits/{id}/queue", "queue.manage|visits.manage", s.queue)
	s.route(m, mw, "POST", "staff/visits/{id}/queue/reorder", "queue.manage|visits.manage", s.queueReorder)
	s.route(m, mw, "POST", "staff/visits/{id}/cancel", "queue.manage|visits.manage", s.cancelVisit)
	s.route(m, mw, "GET", "staff/dashboard", "patients.read", s.dashboard)
}

// requiredFields reads the type's intake requirements whether or not it is
// still enabled: attendance of an existing booking keeps the booked type.
// Callers that accept a newly chosen type check it with visitPrice first.
func (s *Service) requiredFields(ctx context.Context, q queryer, kind string) ([]string, error) {
	c, err := schedule(ctx, q)
	if err != nil {
		return nil, err
	}
	v, ok := c.ConfiguredType(kind)
	if !ok {
		return nil, core.E("invalid_visit_type", 400)
	}
	fields, err := intakeFields(ctx, q)
	if err != nil {
		return nil, err
	}
	out := []string{}
	seen := map[string]bool{}
	for _, f := range fields {
		if !req(f.Key) {
			return nil, core.E("invalid_vitals", 409)
		}
		if f.Required && !seen[f.Key] {
			seen[f.Key] = true
			out = append(out, f.Key)
		}
	}
	for _, key := range v.RequiredFields {
		if !req(key) {
			return nil, core.E("invalid_vitals", 409)
		}
		if !seen[key] {
			seen[key] = true
			out = append(out, key)
		}
	}
	return out, nil
}

// Fill automatic measurement times only on writes, inside the idempotent
// command. Copy the map to keep the incoming command payload unchanged.
func withMeasurementTimes(values map[string]Measurement, now time.Time) map[string]Measurement {
	next := make(map[string]Measurement, len(values))
	for key, value := range values {
		if value.MeasuredAt == "" {
			value.MeasuredAt = core.Time(now)
		}
		next[key] = value
	}
	return next
}

// validateChangedMeasurements applies the measurement rules to new or changed
// values only. A form resubmits every observation of the visit, so an unchanged
// value saved under earlier rules (for example a height without posture) must
// not block correcting a different measurement. Identical values are already
// stored, so skipping them cannot introduce invalid data.
func (s *Service) validateChangedMeasurements(values, previous map[string]Measurement) error {
	if len(values) > 100 {
		return core.E("invalid_observations", 400)
	}
	changed := make(map[string]Measurement, len(values))
	for key, value := range values {
		if before, existed := previous[key]; existed && core.JSON(before) == core.JSON(value) {
			continue
		}
		changed[key] = value
	}
	return s.validateMeasurements(changed)
}

func (s *Service) validateMeasurements(values map[string]Measurement) error {
	if len(values) > 100 {
		return core.E("invalid_observations", 400)
	}
	for key, m := range values {
		reject := func(code, reason string) error {
			return core.WithDetails(core.E(code, 400), measurementDetails(intakeField{Key: key}, reason))
		}
		if !req(key) || key == "chiefComplaint" {
			return reject("invalid_observations", "unknown_field")
		}
		if len(m.Unit) > 40 {
			return reject("invalid_observations", "unit_length")
		}
		if !req(m.MeasuredAt) {
			return reject("invalid_observations", "time")
		}
		if !measurements.Primitive(m.Value) {
			return reject("invalid_observations", "value")
		}
		if len(m.LinkedValues) > 30 {
			return reject("invalid_observations", "linked_limit")
		}
		for linkedKey, value := range m.LinkedValues {
			if !req(linkedKey) || !measurements.Primitive(value) {
				details := measurementDetails(intakeField{Key: key}, "value")
				details.LinkedFieldKey = linkedKey
				return core.WithDetails(core.E("invalid_observations", 400), details)
			}
		}
		value, numeric := measurements.Number(m.Value)
		at, err := timeValue(m.MeasuredAt)
		if err != nil || at.After(s.e.Now()) {
			return reject("invalid_measurement_time", "time")
		}
		switch key {
		case "weight":
			if !numeric {
				return reject("invalid_weight", "number")
			}
			if m.Unit != "kg" {
				return measurementUnitError("invalid_weight", key, "kg", m.Unit)
			}
			if value <= 0 || value > 300 {
				return reject("invalid_weight", "range")
			}
		case "height":
			if !numeric {
				return reject("invalid_height", "number")
			}
			if m.Unit != "cm" {
				return measurementUnitError("invalid_height", key, "cm", m.Unit)
			}
			if value <= 0 || value > 250 {
				return reject("invalid_height", "range")
			}
			if m.Posture != "standing" && m.Posture != "recumbent" {
				return reject("invalid_height", "posture")
			}
		case "headCircumference":
			if !numeric {
				return reject("invalid_head_circumference", "number")
			}
			if m.Unit != "cm" {
				return measurementUnitError("invalid_head_circumference", key, "cm", m.Unit)
			}
			if value <= 0 || value > 100 {
				return reject("invalid_head_circumference", "range")
			}
		case "bmi":
			if !numeric {
				return reject("invalid_bmi", "number")
			}
			if m.Unit != "kg/m²" {
				return measurementUnitError("invalid_bmi", key, "kg/m²", m.Unit)
			}
			if value <= 0 || value > 100 {
				return reject("invalid_bmi", "range")
			}
		case "temperature":
			if !numeric {
				return reject("invalid_temperature", "number")
			}
			if m.Unit != "°C" {
				return measurementUnitError("invalid_temperature", key, "°C", m.Unit)
			}
			if value < 25 || value > 45 {
				return reject("invalid_temperature", "range")
			}
		}
	}
	return nil
}
func visitRow(ctx context.Context, q queryer, id string) (map[string]any, error) {
	return one(ctx, q, "SELECT v.*,"+core.VisitLifecycleFields("v")+","+core.VisitDateExpression("v")+" AS visit_date,COALESCE((SELECT note FROM visit_doctor_notes WHERE visit_id=v.id),'') AS doctor_note,COALESCE(origin.origin,'') AS registration_origin,bp.booking_day,bp.booking_order,p.name AS patient_name,"+patientNumberFields+visitPaymentFields+" FROM visits v JOIN patients p ON p.id=v.patient_id LEFT JOIN visit_registration_origins origin ON origin.visit_id=v.id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=v.appointment_id WHERE v.id=?", id)
}

var visitHistoryProjection = "SELECT v.*," + core.VisitLifecycleFields("v") + "," + core.VisitDateExpression("v") + " AS visit_date,COALESCE((SELECT note FROM visit_doctor_notes WHERE visit_id=v.id),'') AS doctor_note,p.name AS patient_name,p.dob AS patient_dob,p.dob_estimated AS patient_dob_estimated,p.gender AS patient_gender,p.address AS patient_address,bp.booking_day,bp.booking_order,a.start_at AS booking_start_at,a.status AS booking_status,CASE WHEN origin.origin='booking' THEN a.created_at END AS booking_created_at,COALESCE(reg.source,a.source,'') AS source,COALESCE(reg.notes,a.notes,'') AS notes,COALESCE(origin.origin,'') AS registration_origin," + visitTypeNamesSQL("v.visit_type") + "," + patientNumberFields + visitPaymentFields + " FROM visits v JOIN patients p ON p.id=v.patient_id LEFT JOIN visit_registration reg ON reg.visit_id=v.id LEFT JOIN appointments a ON a.id=v.appointment_id LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id LEFT JOIN visit_registration_origins origin ON origin.visit_id=v.id"

func (s *Service) visitList(w http.ResponseWriter, r *http.Request) {
	if err := s.e.SyncWorkday(r.Context()); err != nil {
		core.Fail(w, r, err)
		return
	}
	where, args := "1=1", []any{}
	lifecycle := r.URL.Query().Get("lifecycle")
	if lifecycle != "" && lifecycle != "all" && lifecycle != "open" && lifecycle != "closed" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if lifecycle == "open" || (lifecycle == "" && r.URL.Query().Get("id") == "" && r.URL.Query().Get("patientId") == "" && receptionChoice(r.URL.Query().Get("status"), "waiting", "in_room")) {
		where += " AND v.id IN " + core.OperationalVisitIDsSQL + " AND " + core.OpenVisitSQL("v")
	} else if lifecycle == "closed" {
		where += " AND NOT (" + core.OpenVisitSQL("v") + ")"
	}
	for field, col := range map[string]string{"patientId": "v.patient_id", "id": "v.id", "status": "v.status"} {
		if v := r.URL.Query().Get(field); v != "" {
			if field == "patientId" {
				root, err := canonicalPatient(r.Context(), s.e.DB, v)
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				v = root
				where += " AND " + col + " IN " + staffPatientFamily
			} else {
				where += " AND " + col + "=?"
			}
			args = append(args, v)
		}
	}
	if r.URL.Query().Get("view") == "count" {
		var count int64
		err := s.e.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM visits v WHERE "+where, args...).Scan(&count)
		core.Handle(w, r, map[string]any{"count": count}, err)
		return
	}
	out, err := pageRows(w, r, s.e.DB, visitHistoryProjection+" WHERE "+where+" ORDER BY v.created_at DESC,v.id DESC", args...)
	if err == nil {
		err = core.AddVisitRoomSessions(r.Context(), s.e.DB, out)
	}
	if err == nil {
		err = addPatientNationalIDs(r.Context(), s.e.DB, core.ActorFrom(r.Context()), out)
	}
	projectVisits(out, core.ActorFrom(r.Context()))
	core.Handle(w, r, out, err)
}
func (s *Service) arrive(w http.ResponseWriter, r *http.Request) {
	var in visitInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.Source != nil && (strings.TrimSpace(*in.Source) != *in.Source || !req(*in.Source) || utf8.RuneCountInString(*in.Source) > 100) || in.Notes != nil && len(*in.Notes) > 10000 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	s.command(w, r, "visit.arrive", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		a := core.ActorFrom(ctx)
		skipIntake, err := directEntryAllowed(ctx, tx, in.EnterRoom)
		if err != nil {
			return nil, err
		}
		if in.EnterRoom && !receptionQueueManage(a) {
			return nil, core.E("forbidden", 403)
		}
		if len(in.ChiefComplaint) > 0 || len(in.Observations) > 0 {
			// These are new intake writes, not replay authorization. A confirmed
			// retry can still receive its projected receipt after losing intake rights.
			if !canAny(a, "visits.intake.create|clinical.create") {
				return nil, core.E("forbidden", 403)
			}
			current, err := receptionStoredActor(ctx, tx, a.ID)
			if err != nil {
				return nil, err
			}
			if !canAny(current, "visits.intake.create|clinical.create") {
				return nil, core.E("forbidden", 403)
			}
		}
		root, err := canonicalPatient(ctx, tx, in.PatientID)
		if err != nil {
			return nil, err
		}
		if in.AppointmentID == "" {
			in.PatientID = root
		}
		if len(in.ChiefComplaint) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		in.Observations = withMeasurementTimes(in.Observations, s.e.CommandTime(tx))
		if err := s.validateMeasurements(in.Observations); err != nil {
			return nil, err
		}
		if err := s.validateConfiguredMeasurements(ctx, tx, in.Observations, nil); err != nil {
			return nil, err
		}
		// A same-day cutoff may already have advanced the operational date
		// this evening. Tomorrow's attendance still waits for its calendar date.
		day, _, _, err := s.operatingWindow(ctx, tx)
		if err != nil {
			return nil, err
		}
		if day > s.operationTime(tx).In(workday.Location()).Format("2006-01-02") {
			return nil, core.E("attendance_day_mismatch", 409)
		}
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE patient_id IN "+staffPatientFamily+" AND status IN ('waiting','in_room') AND "+core.OpenVisitSQL(""), root).Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("patient_already_arrived", 409)
		}
		appointment := in.AppointmentID
		policy, err := registrationPolicy(ctx, tx)
		if err != nil {
			return nil, err
		}
		if policy.RequireRegistrationComplaint && !req(in.ChiefComplaint) {
			complaint := ""
			if appointment != "" {
				complaint, err = bookingPolicyComplaint(ctx, tx, appointment)
				if err != nil {
					return nil, err
				}
			}
			if !req(complaint) {
				return nil, core.E("registration_complaint_required", 400)
			}
		}
		if appointment == "" && policy.BlockRepeatDirectSameDay {
			prior, err := rows(ctx, tx, `SELECT id FROM visits WHERE patient_id IN `+staffPatientFamily+` AND status<>'cancelled'`, root)
			if err != nil {
				return nil, err
			}
			for _, v := range prior {
				previousDay, err := visitOperatingDay(ctx, tx, v["id"].(string))
				if err != nil {
					return nil, err
				}
				if previousDay == day {
					return nil, core.E("patient_registered_same_day", 409)
				}
			}
		}
		registrationOrigin := "direct"
		if appointment != "" {
			registrationOrigin = "booking"
		}
		var slot, kind, priority, end, status string
		if appointment == "" {
			if err := s.requireHolidayNow(ctx, tx, holidays.DirectVisit); err != nil {
				return nil, err
			}
			source, notes := "walk-in", ""
			if in.Source != nil {
				source = *in.Source
			} else {
				var raw string
				err := tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='registrationSources'`).Scan(&raw)
				if err == nil {
					settings, parseErr := config.ParseRegistrationSources(json.RawMessage(raw))
					if parseErr != nil {
						return nil, core.E("invalid_configuration", 409)
					}
					source = settings.DefaultRegistration
				} else if !errors.Is(err, sql.ErrNoRows) {
					return nil, err
				}
			}
			if in.Notes != nil {
				notes = *in.Notes
			}
			ap, err := s.reserveTx(ctx, tx, a, appointmentInput{PatientID: in.PatientID, StartAt: in.SlotAt, VisitType: in.VisitType, Priority: in.Priority, Source: source, Notes: notes, CapacityOverride: in.CapacityOverride}, reservationOptions{WalkIn: true, HolidayAction: holidays.DirectVisit, BlockPendingRequest: true})
			if err != nil {
				return nil, err
			}
			appointment = ap["id"].(string)
			slot = ap["startAt"].(string)
			kind = ap["visitType"].(string)
			priority = ap["priority"].(string)
			status = "scheduled"
			end = ap["endAt"].(string)
		} else {
			var patient string
			var appointmentVersion int64
			var arrived, bookingDay sql.NullString
			err := tx.QueryRowContext(ctx, `SELECT a.patient_id,a.start_at,a.end_at,a.visit_type,a.priority,a.status,a.arrived_at,a.version,bp.booking_day FROM appointments a LEFT JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.id=?`, appointment).Scan(&patient, &slot, &end, &kind, &priority, &status, &arrived, &appointmentVersion, &bookingDay)
			if errors.Is(err, sql.ErrNoRows) {
				return nil, core.E("not_found", 404)
			}
			if err != nil {
				return nil, err
			}
			// Compare only for a fresh mutation: confirmed identical-key replay
			// must survive the appointment's attendance version increment.
			if in.AppointmentVersion != nil && *in.AppointmentVersion != appointmentVersion {
				return nil, core.E("conflict", 409)
			}
			appointmentRoot, err := canonicalPatient(ctx, tx, patient)
			if err != nil {
				return nil, err
			}
			if appointmentRoot != root || arrived.Valid || (status != "scheduled" && status != "no_show") {
				return nil, core.E("appointment_unavailable", 409)
			}
			// The canonical selection is an operational equality check only; the
			// visit remains anchored to the appointment's original child.
			in.PatientID = patient
			if in.VisitType != "" && in.VisitType != kind || in.Priority != "" && in.Priority != priority {
				return nil, core.E("appointment_mismatch", 400)
			}
			if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE appointment_id=?", appointment).Scan(&n); err != nil {
				return nil, err
			}
			if n > 0 {
				return nil, core.E("attendance_exists", 409)
			}
			// The booking's selected date is compared with the saved active
			// workday, using this command's single captured instant. Midnight
			// alone must neither expire yesterday's workday nor admit tomorrow.
			if !bookingDay.Valid {
				start, err := timeValue(slot)
				if err != nil {
					return nil, err
				}
				loc, err := time.LoadLocation("Africa/Cairo")
				if err != nil {
					return nil, err
				}
				bookingDay.String = start.In(loc).Format("2006-01-02")
			}
			day, err := s.queueDay(ctx, tx)
			if err != nil {
				return nil, err
			}
			if bookingDay.String != day {
				return nil, core.E("attendance_day_mismatch", 409)
			}
			if err = s.requireHolidayNow(ctx, tx, holidays.Attendance); err != nil {
				return nil, err
			}
		}
		if policy.DisableUrgent && priority == "urgent" {
			return nil, core.E("registration_action_disabled", 409)
		}
		if err = saveRegistrationPayment(ctx, tx, appointment, in.PaymentMode, in.TransferType); err != nil {
			return nil, err
		}
		var dailyBooking int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM appointment_booking_positions WHERE appointment_id=? AND active=1`, appointment).Scan(&dailyBooking); err != nil {
			return nil, err
		}
		if dailyBooking == 0 {
			if _, err := timeValue(slot); err != nil {
				return nil, err
			}
		}
		late := false
		if dailyBooking == 0 {
			ends, err := timeValue(end)
			if err != nil {
				return nil, err
			}
			late = !s.e.CommandTime(tx).Before(ends)
		}
		required, err := s.requiredFields(ctx, tx, kind)
		if err != nil {
			return nil, err
		}
		cohort, err := s.currentQueue(ctx, tx)
		if err != nil {
			return nil, err
		}
		var order int64 = 1
		for _, v := range cohort {
			if next := v["queueOrder"].(int64) + 1; v["status"] == "waiting" && next > order {
				order = next
			}
		}
		// Carry only the immutable, originally linked guardian submission.
		// This is trusted historical input, not a new queue-only intake write.
		var sourceRequest, originalComplaint, sourceGuardian, submittedAt string
		sourceErr := tx.QueryRowContext(ctx, `SELECT r.id,r.chief_complaint,r.guardian_id,r.created_at
         FROM booking_requests r JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
         JOIN appointments a ON a.id=r.appointment_id AND a.patient_id=r.patient_id AND a.actor_id=r.guardian_id AND a.source='guardian'
         WHERE r.appointment_id=? AND r.patient_id=? AND r.status='approved'`, appointment, in.PatientID).Scan(&sourceRequest, &originalComplaint, &sourceGuardian, &submittedAt)
		if sourceErr != nil && !errors.Is(sourceErr, sql.ErrNoRows) {
			return nil, sourceErr
		}
		if in.ChiefComplaint == "" {
			// Carry already authorized booking intake without requiring the queue
			// operator to submit a new clinical write when recording attendance.
			var saved bool
			in.ChiefComplaint, saved, err = appointmentComplaint(ctx, tx, appointment)
			if err != nil {
				return nil, err
			}
			if !saved && sourceErr == nil {
				in.ChiefComplaint = originalComplaint
			}
		}
		id := core.ID()
		stamp := core.Time(s.e.CommandTime(tx))
		if _, err = tx.ExecContext(ctx, "INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,chief_complaint,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", id, in.PatientID, appointment, kind, priority, slot, stamp, order, core.JSON(required), core.JSON(in.Observations), in.ChiefComplaint, stamp); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_registration_origins(visit_id,origin) VALUES(?,?)`, id, registrationOrigin); err != nil {
			return nil, err
		}
		doctorNote, err := appointmentDoctorNote(ctx, tx, appointment)
		if err != nil {
			return nil, err
		}
		if in.DoctorNote != nil {
			doctorNote = *in.DoctorNote
		}
		if err = saveDoctorNote(ctx, tx, "visit", id, &doctorNote); err != nil {
			return nil, err
		}
		if sourceRequest != "" {
			if _, err = tx.ExecContext(ctx, "INSERT INTO visit_intake_sources(visit_id,request_id,original_complaint,guardian_id,submitted_at) VALUES(?,?,?,?,?)", id, sourceRequest, originalComplaint, sourceGuardian, submittedAt); err != nil {
				return nil, err
			}
		}
		operatingDay, err := s.queueDay(ctx, tx)
		if err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO visit_registration(visit_id,operating_day,source,notes) SELECT ?,?,source,notes FROM appointments WHERE id=?`, id, operatingDay, appointment); err != nil {
			return nil, err
		}
		if in.Source != nil || in.Notes != nil {
			if _, err = tx.ExecContext(ctx, `UPDATE visit_registration SET source=COALESCE(?,source),notes=COALESCE(?,notes) WHERE visit_id=?`, in.Source, in.Notes, id); err != nil {
				return nil, err
			}
		}
		if err = s.autoOrderWaiting(ctx, tx); err != nil {
			return nil, err
		}
		newStatus := "arrived"
		note := ""
		if status == "no_show" {
			newStatus = status
		}
		if late || status == "no_show" {
			note = "\nLate attendance; original status=" + status
			if req(in.LateArrivalReason) {
				note = "\nLate attendance: " + in.LateArrivalReason + "; original status=" + status
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE appointments SET arrived_at=?,status=?,notes=notes||?,version=version+1 WHERE id=?", stamp, newStatus, note, appointment); err != nil {
			return nil, err
		}
		if err = s.deactivateBookingPosition(ctx, tx, appointment); err != nil {
			return nil, err
		}
		if in.EnterRoom {
			// Registration and room entry commit together, so a failed entry
			// never leaves a half-registered visit behind.
			if _, err = s.enterRoomTx(ctx, tx, a, id, skipIntake); err != nil {
				return nil, err
			}
		}
		return registeredVisitRow(ctx, tx, id)
	})
}
func (s *Service) observations(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version            int64                  `json:"version"`
		ChiefComplaint     string                 `json:"chiefComplaint"`
		Observations       map[string]Measurement `json:"observations"`
		Reason             string                 `json:"reason"`
		AdditionalRequired []string               `json:"additionalRequired"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.observations", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		a := core.ActorFrom(ctx)
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		if len(in.ChiefComplaint) > 10000 {
			return nil, core.E("invalid_input", 400)
		}
		in.Observations = withMeasurementTimes(in.Observations, s.e.CommandTime(tx))
		var old, history, complaint, status, required string
		if err := tx.QueryRowContext(ctx, "SELECT observations,observation_history,chief_complaint,status,requirements FROM visits WHERE id=?", id).Scan(&old, &history, &complaint, &status, &required); err != nil {
			return nil, err
		}
		// Malformed stored observations are rejected below; here they only mean
		// that every submitted value counts as changed.
		var stored map[string]Measurement
		_ = json.Unmarshal([]byte(old), &stored)
		if err := s.validateChangedMeasurements(in.Observations, stored); err != nil {
			return nil, err
		}
		if status == "cancelled" {
			return nil, core.E("conflict", 409)
		}
		var entered int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM room_sessions WHERE visit_id=?", id).Scan(&entered); err != nil {
			return nil, err
		}
		if entered > 0 && (!core.CanAny(a, "clinical.create|clinical.write|clinical.delete") || !req(in.Reason)) {
			return nil, core.E("clinical_correction_required", 403)
		}
		var oldValues map[string]Measurement
		if json.Unmarshal([]byte(old), &oldValues) != nil {
			return nil, core.E("invalid_observations", 409)
		}
		if err := s.validateConfiguredMeasurements(ctx, tx, in.Observations, oldValues); err != nil {
			return nil, err
		}
		// An empty form over an empty intake saves nothing; clearing saved values
		// and adding required fields remain real changes.
		if !req(in.ChiefComplaint) && len(in.Observations) == 0 && len(in.AdditionalRequired) == 0 && len(oldValues) == 0 && !req(complaint) {
			return nil, core.E("intake_empty", 400)
		}
		if (len(oldValues) > 0 || req(complaint)) && !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		var snapshots []any
		if json.Unmarshal([]byte(history), &snapshots) != nil {
			return nil, core.E("invalid_observation_history", 409)
		}
		snapshots = append(snapshots, map[string]any{"observations": oldValues, "chiefComplaint": complaint, "actorId": a.ID, "createdAt": core.Time(s.e.CommandTime(tx)), "reason": in.Reason})
		var keys []string
		if json.Unmarshal([]byte(required), &keys) != nil {
			return nil, core.E("invalid_requirements", 409)
		}
		if len(in.AdditionalRequired) > 0 {
			if !a.Can("clinical.write") {
				return nil, core.E("forbidden", 403)
			}
			seen := map[string]bool{}
			for _, k := range keys {
				seen[k] = true
			}
			for _, k := range in.AdditionalRequired {
				if !req(k) {
					return nil, core.E("invalid_input", 400)
				}
				if !seen[k] {
					keys = append(keys, k)
					seen[k] = true
				}
			}
		}
		if _, err := tx.ExecContext(ctx, "UPDATE visits SET observations=?,chief_complaint=?,observation_history=?,requirements=?,version=version+1 WHERE id=?", core.JSON(in.Observations), in.ChiefComplaint, core.JSON(snapshots), core.JSON(keys), id); err != nil {
			return nil, err
		}
		return visitRow(ctx, tx, id)
	})
}
func (s *Service) RoomEntry(ctx context.Context, a core.Actor, key, id string, version int64) (any, error) {
	return s.roomEntry(ctx, a, key, id, version, false)
}

// roomEntry with direct set is the combined workflow's entry that skips the
// pre-examination intake requirements.
func (s *Service) roomEntry(ctx context.Context, a core.Actor, key, id string, version int64, direct bool) (any, error) {
	if a.Portal != "staff" {
		return nil, core.E("forbidden", 403)
	}
	if !receptionQueueManage(a) {
		return nil, core.E("forbidden", 403)
	}
	ctx = receptionCommandAuthority(ctx, a, "queue.manage|visits.manage")
	return s.e.Command(ctx, a, key, "visit.room_entry", id, roomEntryInput{version, direct}, func(tx *sql.Tx) (any, error) {
		if err := core.Version(tx, ctx, "visits", id, version); err != nil {
			return nil, err
		}
		skipIntake, err := directEntryAllowed(ctx, tx, direct)
		if err != nil {
			return nil, err
		}
		return s.enterRoomTx(ctx, tx, a, id, skipIntake)
	})
}

// directEntryAllowed accepts a direct entry only in the combined workflow,
// where measurements are recorded during the examination instead of before it.
func directEntryAllowed(ctx context.Context, tx *sql.Tx, direct bool) (bool, error) {
	if !direct {
		return false, nil
	}
	mode, err := core.ReadWorkflowMode(ctx, tx)
	if err != nil {
		return false, err
	}
	if mode != core.WorkflowCombined {
		return false, core.E("invalid_input", 400)
	}
	return true, nil
}

// enterRoomTx moves a waiting visit into the exam room inside the caller's
// transaction. skipIntake bypasses the pre-examination intake requirements.
func (s *Service) enterRoomTx(ctx context.Context, tx *sql.Tx, a core.Actor, id string, skipIntake bool) (map[string]any, error) {
	var patient, status, required, body, complaint string
	if err := tx.QueryRowContext(ctx, "SELECT patient_id,status,requirements,observations,chief_complaint FROM visits WHERE id=?", id).Scan(&patient, &status, &required, &body, &complaint); err != nil {
		return nil, err
	}
	if status != "waiting" && status != "post_consultation" {
		return nil, core.E("visit_not_waiting", 409)
	}
	if status == "post_consultation" {
		root, err := canonicalPatient(ctx, tx, patient)
		if err != nil {
			return nil, err
		}
		var active int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM visits WHERE id<>? AND patient_id IN "+staffPatientFamily+" AND status IN ('waiting','in_room') AND "+core.OpenVisitSQL(""), id, root).Scan(&active); err != nil {
			return nil, err
		}
		if active > 0 {
			return nil, core.E("patient_already_arrived", 409)
		}
	}
	day, err := s.queueDay(ctx, tx)
	if err != nil {
		return nil, err
	}
	operatingDay, err := visitOperatingDay(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	if operatingDay > day {
		return nil, core.E("visit_operating_day_mismatch", 409)
	}
	warnings, err := s.roomEntryWarnings(ctx, tx, id, status)
	if err != nil {
		return nil, err
	}
	var keys []string
	var values map[string]Measurement
	if json.Unmarshal([]byte(required), &keys) != nil || json.Unmarshal([]byte(body), &values) != nil {
		return nil, core.E("invalid_intake", 409)
	}
	if err := s.validateMeasurements(values); err != nil {
		return nil, err
	}
	policy, err := loadRoomEntryIntakePolicy(ctx, tx)
	if err != nil {
		return nil, err
	}
	if !skipIntake && !intakeRequirementsMet(keys, values, complaint, policy) {
		return nil, core.E("intake_incomplete", 409)
	}
	if err := s.removeWaitingQueuePosition(ctx, tx, id); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES(?,?,?,?)", core.ID(), id, core.Time(s.e.CommandTime(tx)), a.ID); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE visits SET status='in_room',version=version+1 WHERE id=?", id); err != nil {
		return nil, err
	}
	result, err := visitRow(ctx, tx, id)
	if err == nil && len(warnings) > 0 {
		result["entryWarnings"] = warnings
	}
	return result, err
}

func (s *Service) roomEntryWarnings(ctx context.Context, q queryer, id, status string) ([]string, error) {
	warnings := []string{}
	if status != "waiting" {
		return warnings, nil
	}
	cohort, err := s.currentQueue(ctx, q)
	if err != nil {
		return nil, err
	}
	for _, visit := range cohort {
		if visit["status"] == "waiting" {
			if visit["id"] != id {
				warnings = append(warnings, "out_of_turn")
			}
			break
		}
	}
	return warnings, nil
}

type roomExitInput struct {
	Version int64  `json:"version"`
	Status  string `json:"status,omitempty"`
}

func (s *Service) RoomExit(ctx context.Context, a core.Actor, key, id string, version int64, status string) (any, error) {
	if a.Portal != "staff" {
		return nil, core.E("forbidden", 403)
	}
	if !receptionQueueManage(a) {
		return nil, core.E("forbidden", 403)
	}
	ctx = receptionCommandAuthority(ctx, a, "queue.manage|visits.manage")
	return s.e.Command(ctx, a, key, "visit.room_exit", id, roomExitInput{version, status}, func(tx *sql.Tx) (any, error) {
		nextStatus := status
		if nextStatus == "" {
			nextStatus = "post_consultation"
		}
		if nextStatus != "waiting" && nextStatus != "post_consultation" {
			return nil, core.E("invalid_input", 400)
		}
		if err := core.Version(tx, ctx, "visits", id, version); err != nil {
			return nil, err
		}
		var patient, status string
		if err := tx.QueryRowContext(ctx, "SELECT patient_id,status FROM visits WHERE id=?", id).Scan(&patient, &status); err != nil {
			return nil, err
		}
		if status != "in_room" {
			return nil, core.E("visit_not_in_room", 409)
		}
		var session string
		if err := tx.QueryRowContext(ctx, "SELECT id FROM room_sessions WHERE visit_id=? AND exited_at IS NULL", id).Scan(&session); errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_in_room", 409)
		} else if err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE room_sessions SET exited_at=?,exited_by=? WHERE id=?", core.Time(s.e.CommandTime(tx)), a.ID, session); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE visits SET status=?,version=version+1 WHERE id=?", nextStatus, id); err != nil {
			return nil, err
		}
		if nextStatus == "waiting" {
			if err := s.autoOrderWaiting(ctx, tx); err != nil {
				return nil, err
			}
			cohort, err := s.currentQueue(ctx, tx)
			if err != nil {
				return nil, err
			}
			if err := s.compactWaitingPositions(ctx, tx, cohort, ""); err != nil {
				return nil, err
			}
		}
		return visitRow(ctx, tx, id)
	})
}
func (s *Service) queue(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version    int64  `json:"version"`
		QueueOrder int64  `json:"queueOrder"`
		Reason     string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.queue", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if in.QueueOrder < 1 || in.QueueOrder > 100000 || !req(in.Reason) {
			return nil, core.E("invalid_input", 400)
		}
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		var status string
		var old int64
		if err := tx.QueryRowContext(ctx, "SELECT status,queue_order FROM visits WHERE id=?", id).Scan(&status, &old); err != nil {
			return nil, err
		}
		if status != "waiting" {
			return nil, core.E("visit_not_waiting", 409)
		}
		day, err := s.queueDay(ctx, tx)
		if err != nil {
			return nil, err
		}
		operatingDay, err := visitOperatingDay(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if operatingDay > day {
			return nil, core.E("visit_operating_day_mismatch", 409)
		}
		cohort, err := s.currentQueue(ctx, tx)
		if err != nil {
			return nil, err
		}
		for _, v := range cohort {
			if v["id"] == id || v["status"] != "waiting" {
				continue
			}
			rank := v["queueOrder"].(int64)
			next := rank
			if in.QueueOrder < old && rank >= in.QueueOrder && rank < old {
				next++
			}
			if in.QueueOrder > old && rank > old && rank <= in.QueueOrder {
				next--
			}
			if next != rank {
				if _, err := tx.ExecContext(ctx, "UPDATE visits SET queue_order=?,version=version+1 WHERE id=?", next, v["id"]); err != nil {
					return nil, err
				}
			}
		}
		if _, err := tx.ExecContext(ctx, "UPDATE visits SET queue_order=?,version=version+1 WHERE id=?", in.QueueOrder, id); err != nil {
			return nil, err
		}
		if err := s.recordQueueOverride(ctx, tx, id, old, in.QueueOrder, in.Reason); err != nil {
			return nil, err
		}
		return visitRow(ctx, tx, id)
	})
}
func (s *Service) cancelVisit(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64  `json:"version"`
		Reason  string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "visit.cancel", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		var status string
		var appointment sql.NullString
		if err := tx.QueryRowContext(ctx, "SELECT status,appointment_id FROM visits WHERE id=?", id).Scan(&status, &appointment); err != nil {
			return nil, err
		}
		var occupied int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM room_sessions WHERE visit_id=? AND exited_at IS NULL", id).Scan(&occupied); err != nil {
			return nil, err
		}
		if status == "cancelled" || occupied > 0 {
			return nil, core.E("occupied_visit_cannot_cancel", 409)
		}
		if err := s.removeWaitingQueuePosition(ctx, tx, id); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE visits SET status='cancelled',cancelled_at=?,cancellation_reason=?,version=version+1 WHERE id=?", core.Time(s.e.CommandTime(tx)), in.Reason, id); err != nil {
			return nil, err
		}
		if appointment.Valid {
			if err := clinic.New(s.e).ReleaseAppointmentAdvancesTx(ctx, tx, appointment.String, in.Reason); err != nil {
				return nil, err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE appointments SET status='cancelled',cancelled_reason=?,version=version+1 WHERE id=?", in.Reason, appointment.String); err != nil {
				return nil, err
			}
			if err := s.deactivateBookingPosition(ctx, tx, appointment.String); err != nil {
				return nil, err
			}
		}
		return visitRow(ctx, tx, id)
	})
}
func dashboardWaitingQuery() string {
	return "SELECT COUNT(*) FROM " + core.OperationalVisitIDsSQL + " active CROSS JOIN visits v ON v.id=active.visit_id WHERE v.status='waiting' AND " + core.OpenVisitSQL("v")
}

func (s *Service) dashboard(w http.ResponseWriter, r *http.Request) {
	stage := time.Now()
	timings := make([]string, 0, 12)
	mark := func(name string) {
		now := time.Now()
		timings = append(timings, fmt.Sprintf("%s;dur=%.3f", name, float64(now.Sub(stage))/float64(time.Millisecond)))
		stage = now
	}
	ctx := r.Context()
	view := r.URL.Query().Get("view")
	if view != "" && view != "workday" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	workdayView := view == "workday"
	if err := s.e.SyncWorkday(ctx); err != nil {
		core.Fail(w, r, err)
		return
	}
	mark("workday")
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	day := s.e.Now().In(loc)
	start, err := clinicDay(day.Format("2006-01-02"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	next, err := nextClinicDay(start)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	a, b := core.Time(start), core.Time(next)
	operatingDay, opStart, opNext, err := s.operatingWindow(ctx, s.e.DB)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	c, d := core.Time(opStart), core.Time(opNext)
	out := map[string]any{"day": operatingDay, "serverNow": core.Time(day), "nextDayAt": d}
	showFinancials := !workdayView && receptionFinancialRead(core.ActorFrom(ctx))
	mark("clock")
	for _, query := range []struct {
		Key, SQL string
		Args     []any
	}{{"patients", "SELECT COUNT(*) FROM patients WHERE canonical_id IS NULL", nil}, {"appointmentsToday", "SELECT COUNT(*) FROM appointments a WHERE a.status<>'cancelled' AND a.id IN " + bookingDayAppointmentIDsSQL, []any{day.Format("2006-01-02"), a, b}}, {"waiting", dashboardWaitingQuery(), nil}, {"inRoom", "SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL", nil}, {"completedToday", "SELECT COUNT(*) FROM room_sessions rs WHERE julianday(rs.exited_at)>=julianday(?) AND julianday(rs.exited_at)<julianday(?) AND NOT EXISTS(SELECT 1 FROM room_session_closures rc WHERE rc.session_id=rs.id)", []any{c, d}}} {
		var n int64
		if query.Key == "patients" && workdayView {
			continue
		}
		if err = s.e.DB.QueryRowContext(ctx, query.SQL, query.Args...).Scan(&n); err != nil {
			core.Fail(w, r, err)
			return
		}
		out[query.Key] = n
		mark(query.Key)
	}
	if showFinancials {
		ledger, err := s.dashboardLedger(ctx)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		out["outstandingMinor"] = ledger.Outstanding
		out["chargeOutstandingMinor"] = ledger.ChargeOutstanding
		out["unallocatedCreditMinor"] = ledger.UnallocatedCredit
		mark("ledger")
	}
	patientDetails := "p.dob AS patient_dob,p.dob_estimated AS patient_dob_estimated,p.gender AS patient_gender,p.address AS patient_address,"
	queue, err := rows(ctx, s.e.DB, "SELECT v.*,"+core.VisitLifecycleFields("v")+",p.name AS patient_name,"+patientDetails+patientNumberFields+" FROM "+core.OperationalVisitIDsSQL+" active CROSS JOIN visits v ON v.id=active.visit_id JOIN patients p ON p.id=v.patient_id WHERE "+core.OpenVisitSQL("v")+" AND (EXISTS(SELECT 1 FROM visit_lifecycle vl WHERE vl.visit_id=v.id AND vl.lifecycle='open') OR v.status IN ('waiting','in_room') OR (v.status='post_consultation' AND julianday(v.arrived_at)>=julianday(?) AND julianday(v.arrived_at)<julianday(?))) ORDER BY v.queue_order,v.slot_at,v.id LIMIT ? OFFSET ?", c, d, limit+1, offset)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	queueMore := len(queue) > limit
	if queueMore {
		queue = queue[:limit]
	}
	out["queueHasMore"] = queueMore
	out["queue"] = queue
	if err = addPatientNationalIDs(ctx, s.e.DB, core.ActorFrom(ctx), queue); err != nil {
		core.Fail(w, r, err)
		return
	}
	projectVisits(queue, core.ActorFrom(ctx))
	mark("queue")
	room, err := rows(ctx, s.e.DB, dashboardRoomsQuery())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out["room"] = nil
	out["rooms"] = room
	if err = addPatientNationalIDs(ctx, s.e.DB, core.ActorFrom(ctx), room); err != nil {
		core.Fail(w, r, err)
		return
	}
	if len(room) > 0 {
		out["room"] = room[0]
	}
	core.SetPageHeaders(w, limit, offset, queueMore)
	mark("rooms")
	w.Header().Set("Server-Timing", strings.Join(timings, ", "))
	core.Reply(w, 200, out)
}
func projectVisits(visits []map[string]any, a core.Actor) {
	if receptionPreparationRead(a) {
		return
	}
	for _, visit := range visits {
		for _, field := range []string{"observations", "observationHistory", "chiefComplaint", "requirements"} {
			delete(visit, field)
		}
	}
}
