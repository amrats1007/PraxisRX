package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

// VisitPaymentReadiness is derived only from the original consultation ledger.
type VisitPaymentReadiness struct {
	ChargeID         string `json:"chargeId"`
	AdjustedMinor    int64  `json:"adjustedMinor"`
	AllocatedMinor   int64  `json:"allocatedMinor"`
	OutstandingMinor int64  `json:"outstandingMinor"`
	Settled          bool   `json:"settled"`
}

func (s *Service) VisitPaymentReadinessTx(ctx context.Context, tx *sql.Tx, visitID string) (VisitPaymentReadiness, error) {
	var out VisitPaymentReadiness
	err := tx.QueryRowContext(ctx, `SELECT id FROM charges WHERE visit_id=? AND description='consultation' AND original_id IS NULL`, visitID).Scan(&out.ChargeID)
	if errors.Is(err, sql.ErrNoRows) {
		return out, core.E("consultation_charge_missing", 409)
	}
	if err != nil {
		return out, err
	}
	b, err := balanceCharge(ctx, tx, out.ChargeID)
	if err != nil {
		return out, err
	}
	out.AdjustedMinor = b.AdjustedMinor
	out.AllocatedMinor = b.AllocatedMinor
	out.OutstandingMinor = b.OutstandingMinor
	out.Settled = b.OutstandingMinor <= 0
	return out, nil
}
func heldCredit(ctx context.Context, q queryer, payment string) (int64, error) {
	var held int64
	err := q.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_minor),0) FROM appointment_advances WHERE payment_id=? AND state='held'`, payment).Scan(&held)
	return held, err
}
func usableCredit(ctx context.Context, q queryer, payment string) (int64, error) {
	b, err := paymentBalance(ctx, q, payment)
	if err != nil {
		return 0, err
	}
	held, err := heldCredit(ctx, q, payment)
	if err != nil {
		return 0, err
	}
	reserved, err := pendingRefundCredit(ctx, q, payment)
	return max(0, b.UnallocatedMinor-held-reserved), err
}

func pendingRefundCredit(ctx context.Context, q queryer, payment string) (int64, error) {
	var reserved int64
	err := q.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_minor),0) FROM refunds WHERE payment_id=? AND status IN ('requested','approved')`, payment).Scan(&reserved)
	return reserved, err
}

// All checks here run before both fresh mutation and immutable command replay.
func financeAuthority(ctx context.Context, permission string, check func(*sql.Tx) error) context.Context {
	return staffCommandAuthority(ctx, permission, check)
}

func staffCommandAuthority(ctx context.Context, permission string, check func(*sql.Tx) error) context.Context {
	a := core.ActorFrom(ctx)
	return core.WithCommandAuthorization(ctx, func(tx *sql.Tx) error {
		if a.Portal != "staff" || !a.Can(permission) {
			return core.E("forbidden", 403)
		}
		var portal, raw string
		var active, restricted int
		if err := tx.QueryRowContext(ctx, `SELECT portal,permissions,active,must_change FROM users WHERE id=?`, a.ID).Scan(&portal, &raw, &active, &restricted); err != nil {
			return err
		}
		current := core.Actor{Portal: portal, Restricted: restricted != 0}
		if json.Unmarshal([]byte(raw), &current.Permissions) != nil || portal != "staff" || active != 1 || !current.Can(permission) {
			return core.E("forbidden", 403)
		}
		if check != nil {
			return check(tx)
		}
		return nil
	})
}
func advanceIdentity(ctx context.Context, q queryer, appointment, payment string) error {
	var patient, paid string
	if err := q.QueryRowContext(ctx, `SELECT a.patient_id,p.patient_id FROM appointments a CROSS JOIN payments p WHERE a.id=? AND p.id=?`, appointment, payment).Scan(&patient, &paid); errors.Is(err, sql.ErrNoRows) {
		return core.E("not_found", 404)
	} else if err != nil {
		return err
	}
	a, err := canonicalPatient(ctx, q, patient)
	if err != nil {
		return err
	}
	p, err := canonicalPatient(ctx, q, paid)
	if err != nil {
		return err
	}
	if a != p {
		return core.E("allocation_patient_mismatch", 400)
	}
	return nil
}
func (s *Service) advancePayment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PaymentID   string `json:"paymentId"`
		AmountMinor int64  `json:"amountMinor"`
		Reason      string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	ctx := financeAuthority(r.Context(), "payments.record", func(tx *sql.Tx) error { return advanceIdentity(r.Context(), tx, id, in.PaymentID) })
	r = r.WithContext(ctx)
	s.command(w, r, "payment.advance", id, in, func(tx *sql.Tx) (any, error) {
		var status string
		var visits int
		if err := tx.QueryRowContext(ctx, `SELECT status,(SELECT COUNT(*) FROM visits WHERE appointment_id=appointments.id) FROM appointments WHERE id=?`, id).Scan(&status, &visits); err != nil {
			return nil, err
		}
		if status == "cancelled" || visits != 0 {
			return nil, core.E("appointment_unavailable", 409)
		}
		return s.holdAdvanceTx(ctx, tx, id, in.PaymentID, in.AmountMinor, in.Reason)
	})
}
func (s *Service) advanceEventTx(ctx context.Context, tx *sql.Tx, appointment string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,'appointment.funding',?,?)`, core.ID(), core.ActorFrom(ctx).ID, appointment, s.stamp())
	return err
}
func (s *Service) holdAdvanceTx(ctx context.Context, tx *sql.Tx, appointment, payment string, amount int64, reason string) (map[string]any, error) {
	if !money(amount) || !required(reason) {
		return nil, core.E("invalid_input", 400)
	}
	if err := advanceIdentity(ctx, tx, appointment, payment); err != nil {
		return nil, err
	}
	available, err := usableCredit(ctx, tx, payment)
	if err != nil {
		return nil, err
	}
	if amount > available {
		return nil, core.E("allocation_exceeds_payment_credit", 409)
	}
	id := core.ID()
	stamp := s.stamp()
	actor := core.ActorFrom(ctx).ID
	if _, err = tx.ExecContext(ctx, `INSERT INTO appointment_advances(id,appointment_id,payment_id,amount_minor,state,actor_id,created_at,updated_at,reason) VALUES(?,?,?,?,'held',?,?,?,?)`, id, appointment, payment, amount, actor, stamp, stamp, reason); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO appointment_advance_history(id,advance_id,version,amount_minor,state,actor_id,created_at,reason) VALUES(?,?,1,?,'held',?,?,?)`, core.ID(), id, amount, actor, stamp, reason); err != nil {
		return nil, err
	}
	if err = s.advanceEventTx(ctx, tx, appointment); err != nil {
		return nil, err
	}
	return one(ctx, tx, `SELECT id,appointment_id,payment_id,amount_minor,state,version FROM appointment_advances WHERE id=?`, id)
}
func (s *Service) transitionAdvanceTx(ctx context.Context, tx *sql.Tx, id string, amount int64, state, reason string) error {
	var version int64
	var appointment string
	if err := tx.QueryRowContext(ctx, `SELECT version,appointment_id FROM appointment_advances WHERE id=?`, id).Scan(&version, &appointment); err != nil {
		return err
	}
	stamp := s.stamp()
	actor := core.ActorFrom(ctx).ID
	result, err := tx.ExecContext(ctx, `UPDATE appointment_advances SET amount_minor=?,state=?,reason=?,updated_at=?,actor_id=?,version=version+1 WHERE id=? AND version=?`, amount, state, reason, stamp, actor, id, version)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return core.E("conflict", 409)
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO appointment_advance_history(id,advance_id,version,amount_minor,state,actor_id,created_at,reason) VALUES(?,?,?,?,?,?,?,?)`, core.ID(), id, version+1, amount, state, actor, stamp, reason); err != nil {
		return err
	}
	return s.advanceEventTx(ctx, tx, appointment)
}
func (s *Service) ApplyAppointmentAdvancesTx(ctx context.Context, tx *sql.Tx, appointmentID, visitID string) error {
	var valid int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits v JOIN appointments a ON a.id=v.appointment_id WHERE v.id=? AND a.id=? AND v.patient_id=a.patient_id`, visitID, appointmentID).Scan(&valid); err != nil {
		return err
	}
	if valid != 1 {
		return core.E("appointment_mismatch", 409)
	}
	links, err := rows(ctx, tx, `SELECT id,payment_id,amount_minor FROM appointment_advances WHERE appointment_id=? AND state='held' ORDER BY created_at,id`, appointmentID)
	if err != nil {
		return err
	}
	for _, link := range links {
		readiness, err := s.VisitPaymentReadinessTx(ctx, tx, visitID)
		if err != nil {
			return err
		}
		amount := link["amountMinor"].(int64)
		if amount > readiness.OutstandingMinor {
			amount = readiness.OutstandingMinor
		}
		if amount < 0 {
			amount = 0
		}
		state := "allocated"
		if amount == 0 {
			state = "released"
		}
		if amount > 0 {
			if _, err = s.allocationWithAdvance(ctx, tx, link["paymentId"].(string), readiness.ChargeID, amount, "Appointment advance "+link["id"].(string), link["id"].(string)); err != nil {
				return err
			}
		}
		if err = s.transitionAdvanceTx(ctx, tx, link["id"].(string), amount, state, "Attendance applied advance; excess released"); err != nil {
			return err
		}
	}
	return nil
}

// Cancellation releases reservations only; existing receipts and allocations remain facts.
func (s *Service) ReleaseAppointmentAdvancesTx(ctx context.Context, tx *sql.Tx, appointment, reason string) error {
	links, err := rows(ctx, tx, `SELECT id FROM appointment_advances WHERE appointment_id=? AND state='held'`, appointment)
	if err != nil {
		return err
	}
	for _, link := range links {
		if err = s.transitionAdvanceTx(ctx, tx, link["id"].(string), 0, "released", reason); err != nil {
			return err
		}
	}
	reports, err := rows(ctx, tx, `SELECT report_id,version FROM appointment_transfer_reports WHERE appointment_id=? AND state='linked'`, appointment)
	if err != nil {
		return err
	}
	for _, report := range reports {
		id := report["reportId"].(string)
		version := report["version"].(int64)
		if _, err = tx.ExecContext(ctx, `UPDATE appointment_transfer_reports SET state='released',version=version+1,updated_at=?,reason=?,actor_id=? WHERE report_id=? AND version=?`, s.stamp(), reason, core.ActorFrom(ctx).ID, id, version); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO appointment_transfer_history(id,report_id,version,state,actor_id,created_at,reason) VALUES(?,?,?,'released',?,?,?)`, core.ID(), id, version+1, core.ActorFrom(ctx).ID, s.stamp(), reason); err != nil {
			return err
		}
	}
	if len(reports) > 0 {
		return s.advanceEventTx(ctx, tx, appointment)
	}
	return nil
}

// Preserve allocated funds first, then reduce newest held pledges for an executed refund.
func (s *Service) releaseRefundAdvancesTx(ctx context.Context, tx *sql.Tx, payment string, refundAmount int64, reason string) error {
	b, err := paymentBalance(ctx, tx, payment)
	if err != nil {
		return err
	}
	held, err := heldCredit(ctx, tx, payment)
	if err != nil {
		return err
	}
	excess := b.AllocatedMinor + held - (b.NetPaymentMinor - refundAmount)
	if excess <= 0 {
		return nil
	}
	links, err := rows(ctx, tx, `SELECT id,amount_minor FROM appointment_advances WHERE payment_id=? AND state='held' ORDER BY created_at DESC,id DESC`, payment)
	if err != nil {
		return err
	}
	for _, link := range links {
		amount := link["amountMinor"].(int64)
		release := min(amount, excess)
		amount -= release
		state := "held"
		if amount == 0 {
			state = "released"
		}
		if err = s.transitionAdvanceTx(ctx, tx, link["id"].(string), amount, state, reason); err != nil {
			return err
		}
		excess -= release
		if excess <= 0 {
			break
		}
	}
	return nil
}

// A negative ledger allocation reduces the corresponding advance links, never the receipt.
func (s *Service) reconcileAllocatedAdvancesTx(ctx context.Context, tx *sql.Tx, payment, charge, reason string) error {
	var appointment string
	var pair int64
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(appointment_id,'') FROM charges WHERE id=?`, charge).Scan(&appointment); err != nil {
		return err
	}
	if appointment == "" {
		return nil
	}
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations WHERE payment_id=? AND charge_id=?`, payment, charge).Scan(&pair); err != nil {
		return err
	}
	links, err := rows(ctx, tx, `SELECT id,amount_minor FROM appointment_advances WHERE appointment_id=? AND payment_id=? AND state='allocated' ORDER BY created_at,id`, appointment, payment)
	if err != nil {
		return err
	}
	for _, link := range links {
		old := link["amountMinor"].(int64)
		amount := min(old, max(pair, 0))
		pair -= amount
		if amount != old {
			state := "allocated"
			if amount == 0 {
				state = "released"
			}
			if err = s.transitionAdvanceTx(ctx, tx, link["id"].(string), amount, state, reason); err != nil {
				return err
			}
		}
	}
	return nil
}

func appointmentReportIdentity(ctx context.Context, q queryer, appointment, patient, visit string) error {
	var original string
	if err := q.QueryRowContext(ctx, `SELECT patient_id FROM appointments WHERE id=?`, appointment).Scan(&original); errors.Is(err, sql.ErrNoRows) {
		return core.E("not_found", 404)
	} else if err != nil {
		return err
	}
	if original != patient {
		return core.E("appointment_mismatch", 400)
	}
	if visit != "" {
		var matches int
		if err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM visits WHERE id=? AND appointment_id=? AND patient_id=?`, visit, appointment, patient).Scan(&matches); err != nil {
			return err
		}
		if matches != 1 {
			return core.E("appointment_mismatch", 400)
		}
	}
	return nil
}
func (s *Service) linkAppointmentReportTx(ctx context.Context, tx *sql.Tx, report, appointment string) error {
	actor := core.ActorFrom(ctx).ID
	stamp := s.stamp()
	if _, err := tx.ExecContext(ctx, `INSERT INTO appointment_transfer_reports(report_id,appointment_id,state,actor_id,created_at,updated_at,reason) VALUES(?,?,'linked',?,?,?,'Staff booking transfer report')`, report, appointment, actor, stamp, stamp); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO appointment_transfer_history(id,report_id,version,state,actor_id,created_at,reason) VALUES(?,?,1,'linked',?,?,'Staff booking transfer report')`, core.ID(), report, actor, stamp); err != nil {
		return err
	}
	return s.advanceEventTx(ctx, tx, appointment)
}
func (s *Service) applyVerifiedAppointmentReportTx(ctx context.Context, tx *sql.Tx, report, payment string, amount int64) error {
	var appointment, state, status, visit string
	err := tx.QueryRowContext(ctx, `SELECT l.appointment_id,l.state,a.status,COALESCE((SELECT v.id FROM visits v WHERE v.appointment_id=a.id ORDER BY v.created_at DESC,v.id DESC LIMIT 1),'') FROM appointment_transfer_reports l JOIN appointments a ON a.id=l.appointment_id WHERE l.report_id=?`, report).Scan(&appointment, &state, &status, &visit)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if state == "released" || status == "cancelled" {
		return s.advanceEventTx(ctx, tx, appointment)
	}
	if _, err = s.holdAdvanceTx(ctx, tx, appointment, payment, amount, "Verified linked transfer "+report); err != nil {
		return err
	}
	if visit != "" {
		return s.ApplyAppointmentAdvancesTx(ctx, tx, appointment, visit)
	}
	return nil
}

type AppointmentFunding struct {
	Status             string `json:"status"`
	HasPendingTransfer bool   `json:"hasPendingTransfer"`
	QuotedMinor        *int64 `json:"quotedMinor,omitempty"`
	HeldMinor          *int64 `json:"heldMinor,omitempty"`
	OutstandingMinor   *int64 `json:"outstandingMinor,omitempty"`
}

func (s *Service) AppointmentFundingTx(ctx context.Context, tx *sql.Tx, appointment string, details bool) (AppointmentFunding, error) {
	var out AppointmentFunding
	var quote, held int64
	err := tx.QueryRowContext(ctx, `SELECT price_minor,COALESCE((SELECT SUM(amount_minor) FROM appointment_advances WHERE appointment_id=appointments.id AND state='held'),0) FROM appointments WHERE id=?`, appointment).Scan(&quote, &held)
	if err != nil {
		return out, err
	}
	out.HasPendingTransfer, err = s.PendingAppointmentTransferTx(ctx, tx, appointment)
	if err != nil {
		return out, err
	}
	gap := max(0, quote-held)
	switch {
	case quote == 0:
		out.Status = "no_fee"
	case held == 0:
		out.Status = "unfunded"
	case gap > 0:
		out.Status = "partial"
	default:
		out.Status = "covered"
	}
	if details {
		out.QuotedMinor = &quote
		out.HeldMinor = &held
		out.OutstandingMinor = &gap
	}
	return out, nil
}
func (s *Service) PendingAppointmentTransferTx(ctx context.Context, tx *sql.Tx, appointment string) (bool, error) {
	var pending bool
	err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM appointment_transfer_reports l JOIN payment_reports r ON r.id=l.report_id WHERE l.appointment_id=? AND l.state='linked' AND r.status='pending')`, appointment).Scan(&pending)
	return pending, err
}

// Kept once so query-plan tests exercise the exact production statement.
const pendingVisitTransferQuery = `SELECT EXISTS(
 SELECT 1 FROM payment_reports r WHERE r.visit_id=? AND r.status='pending'
) OR EXISTS(
 SELECT 1 FROM visits v
 JOIN appointment_transfer_reports l ON l.appointment_id=v.appointment_id
 JOIN payment_reports r ON r.id=l.report_id
 WHERE v.id=? AND l.state='linked' AND r.status='pending'
)`

func (s *Service) PendingVisitTransferTx(ctx context.Context, tx *sql.Tx, visit string) (bool, error) {
	var pending bool
	err := tx.QueryRowContext(ctx, pendingVisitTransferQuery, visit, visit).Scan(&pending)
	return pending, err
}

func (s *Service) visitFinanceEventTx(ctx context.Context, tx *sql.Tx, visit string) error {
	var appointment string
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(appointment_id,'') FROM visits WHERE id=?`, visit).Scan(&appointment); err != nil {
		return err
	}
	if appointment != "" {
		return s.advanceEventTx(ctx, tx, appointment)
	}
	return nil
}
