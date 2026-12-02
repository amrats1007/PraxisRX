package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/workday"
	"net/http"
)

func registrationPolicy(ctx context.Context, q queryer) (config.RegistrationPolicy, error) {
	var raw string
	err := q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='registrationPolicy'`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		// Transitional reads preserve an older embedded policy until Open's
		// one-time split upgrade runs; standalone values always take precedence.
		err = q.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='registrationSources'`).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			return config.DefaultRegistrationPolicy(), nil
		}
		if err != nil {
			return config.RegistrationPolicy{}, err
		}
		var old struct {
			Policy json.RawMessage `json:"policy"`
		}
		if json.Unmarshal([]byte(raw), &old) != nil {
			return config.RegistrationPolicy{}, core.E("invalid_configuration", 409)
		}
		if len(old.Policy) == 0 || string(old.Policy) == "null" {
			return config.DefaultRegistrationPolicy(), nil
		}
		raw = string(old.Policy)
	}
	if err != nil {
		return config.RegistrationPolicy{}, err
	}
	v, err := config.ParseRegistrationPolicy(json.RawMessage(raw))
	if err != nil {
		return v, core.E("invalid_configuration", 409)
	}
	return v, nil
}

func bookingPolicyComplaint(ctx context.Context, q queryer, id string) (string, error) {
	complaint, saved, err := appointmentComplaint(ctx, q, id)
	if err != nil || saved {
		return complaint, err
	}
	err = q.QueryRowContext(ctx, `SELECT r.chief_complaint
 FROM booking_requests r JOIN booking_request_history origin ON origin.request_id=r.id AND origin.version=1 AND origin.patient_id=r.patient_id AND origin.guardian_id=r.guardian_id
 JOIN appointments a ON a.id=r.appointment_id AND a.patient_id=r.patient_id AND a.actor_id=r.guardian_id AND a.source='guardian'
 WHERE r.appointment_id=? AND r.status='approved'`, id).Scan(&complaint)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return complaint, err
}

// receptionRegistrationPolicy lets reception screens show which actions the
// clinic switched off. It is for display only: commands still enforce it.
func (s *Service) receptionRegistrationPolicy(w http.ResponseWriter, r *http.Request) {
	policy, err := registrationPolicy(r.Context(), s.e.DB)
	core.Handle(w, r, policy, err)
}

func (s *Service) requireRegistrationAction(ctx context.Context, tx *sql.Tx, action string) error {
	p, err := registrationPolicy(ctx, tx)
	if err != nil {
		return err
	}
	disabled := map[string]bool{
		"appointment.cancel":  p.DisableCancellation,
		"visit.cancel":        p.DisableCancellation,
		"appointment.update":  p.DisableRescheduling,
		"appointment.restore": p.DisableRestoration,
		"visit.restore":       p.DisableRestoration,
		"appointment.no_show": p.DisableNoShow,
		"appointment.reorder": p.DisableReorder,
		"visit.queue":         p.DisableReorder,
		"appointment.swap":    p.DisableSwap,
		"visit.carry_forward": p.DisableCarryForward,
		"visit.registration":  p.DisableRegistrationEdit,
	}
	if disabled[action] {
		return core.E("registration_action_disabled", 409)
	}
	return nil
}

// guardianPolicyCodes rewords booking-rule refusals for guardians: they can
// neither close a visit nor change administration settings, so the staff
// instructions in the original messages do not apply to them.
var guardianPolicyCodes = map[string]string{
	"patient_open_visit":  "booking_request_open_visit",
	"booking_disabled":    "booking_request_booking_disabled",
	"booking_date_policy": "booking_request_date_policy",
}

// requireGuardianReservationPolicy applies the booking rules to a guardian's
// request, returning guardian-facing codes for the refusals in guardianPolicyCodes.
func (s *Service) requireGuardianReservationPolicy(ctx context.Context, tx *sql.Tx, in appointmentInput, day string, existing ...bool) error {
	err := s.requireReservationPolicy(ctx, tx, in, day, false, existing...)
	var coded *core.Error
	if errors.As(err, &coded) {
		if code, ok := guardianPolicyCodes[coded.Code]; ok {
			return core.E(code, coded.Status)
		}
	}
	return err
}

// existing marks an edit, swap or restore of a booking that is already saved: stopping new
// bookings does not freeze it, while every other booking rule still applies.
func (s *Service) requireReservationPolicy(ctx context.Context, tx *sql.Tx, in appointmentInput, day string, walkIn bool, existing ...bool) error {
	p, err := registrationPolicy(ctx, tx)
	if err != nil {
		return err
	}
	if p.DisableUrgent && in.Priority == "urgent" || p.DisableCapacityOverride && in.CapacityOverride {
		return core.E("registration_action_disabled", 409)
	}
	if walkIn {
		if p.DisableDirectRegistration {
			return core.E("direct_registration_disabled", 409)
		}
		return nil
	}
	if p.DisableBooking && !(len(existing) > 0 && existing[0]) {
		return core.E("booking_disabled", 409)
	}
	if p.RequireBookingComplaint && (in.ChiefComplaint == nil || !req(*in.ChiefComplaint)) {
		return core.E("booking_complaint_required", 400)
	}
	now := s.e.CommandTime(tx).In(workday.Location())
	today := now.Format("2006-01-02")
	if p.DisableSameDayBooking && day == today || p.MinAdvanceDays > 0 && day < now.AddDate(0, 0, p.MinAdvanceDays).Format("2006-01-02") || p.MaxAdvanceDays > 0 && day > now.AddDate(0, 0, p.MaxAdvanceDays).Format("2006-01-02") {
		return core.E("booking_date_policy", 409)
	}
	if p.BlockBookingWithOpenVisit {
		root, err := canonicalPatient(ctx, tx, in.PatientID)
		if err != nil {
			return err
		}
		var n int
		if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits v WHERE v.patient_id IN `+staffPatientFamily+` AND v.status<>'cancelled' AND `+core.OpenVisitSQL("v"), root).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return core.E("patient_open_visit", 409)
		}
	}
	return nil
}
