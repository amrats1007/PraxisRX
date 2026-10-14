package clinic

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

type PaymentBalance struct {
	PaymentID        string           `json:"paymentId"`
	NetPaymentMinor  int64            `json:"netPaymentMinor"`
	RefundedMinor    int64            `json:"refundedMinor"`
	AllocatedMinor   int64            `json:"allocatedMinor"`
	UnallocatedMinor int64            `json:"unallocatedMinor"`
	Allocations      []map[string]any `json:"allocations"`
}

func paymentBalance(ctx context.Context, q queryer, id string) (PaymentBalance, error) {
	out := PaymentBalance{PaymentID: id}
	var amount int64
	err := q.QueryRowContext(ctx, "SELECT p.amount_minor,COALESCE((SELECT SUM(r.amount_minor) FROM refunds r WHERE r.payment_id=p.id AND r.status='executed'),0),COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.payment_id=p.id),0) FROM payments p WHERE p.id=?", id).Scan(&amount, &out.RefundedMinor, &out.AllocatedMinor)
	if errors.Is(err, sql.ErrNoRows) {
		return out, core.E("not_found", 404)
	}
	out.NetPaymentMinor = amount - out.RefundedMinor
	out.UnallocatedMinor = out.NetPaymentMinor - out.AllocatedMinor
	return out, err
}

type chargeBalance struct {
	PatientID                                       string
	AdjustedMinor, AllocatedMinor, OutstandingMinor int64
	Original                                        bool
}

func balanceCharge(ctx context.Context, q queryer, id string) (chargeBalance, error) {
	var out chargeBalance
	var original sql.NullString
	err := q.QueryRowContext(ctx, "SELECT c.patient_id,c.original_id,c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0),COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a WHERE a.charge_id=c.id),0) FROM charges c WHERE c.id=?", id).Scan(&out.PatientID, &original, &out.AdjustedMinor, &out.AllocatedMinor)
	if errors.Is(err, sql.ErrNoRows) {
		return out, core.E("not_found", 404)
	}
	out.Original = !original.Valid
	out.OutstandingMinor = out.AdjustedMinor - out.AllocatedMinor
	return out, err
}
func canonicalPatient(ctx context.Context, q queryer, id string) (string, error) {
	var root string
	err := q.QueryRowContext(ctx, "WITH RECURSIVE lineage(id,canonical_id) AS (SELECT id,canonical_id FROM patients WHERE id=? UNION SELECT p.id,p.canonical_id FROM patients p JOIN lineage l ON p.id=l.canonical_id) SELECT id FROM lineage WHERE canonical_id IS NULL", id).Scan(&root)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.E("invalid_patient_identity", 409)
	}
	return root, err
}
func (s *Service) getAllocations(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	out, err := paymentBalance(r.Context(), s.E.DB, id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out.Allocations, err = pageRows(w, r, s.E.DB, "SELECT * FROM payment_allocations WHERE payment_id=? ORDER BY created_at DESC,id DESC", id)
	core.Handle(w, r, out, err)
}
func (s *Service) allocatePayment(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ChargeID    string `json:"chargeId"`
		AmountMinor int64  `json:"amountMinor"`
		Reason      string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "payment.allocate", id, in, func(tx *sql.Tx) (any, error) {
		return s.allocation(r.Context(), tx, id, in.ChargeID, in.AmountMinor, in.Reason)
	})
}
func (s *Service) allocation(ctx context.Context, tx *sql.Tx, payment, charge string, amount int64, reason string) (map[string]any, error) {
	return s.allocationWithAdvance(ctx, tx, payment, charge, amount, reason, "")
}

// advanceID is an owned existing reservation, validated against the original charge.
func (s *Service) allocationWithAdvance(ctx context.Context, tx *sql.Tx, payment, charge string, amount int64, reason, advanceID string) (map[string]any, error) {
	if amount == 0 || amount < -1000000000000 || amount > 1000000000000 || !required(reason) {
		return nil, core.E("invalid_input", 400)
	}
	balance, err := paymentBalance(ctx, tx, payment)
	if err != nil {
		return nil, err
	}
	chargeState, err := balanceCharge(ctx, tx, charge)
	if err != nil {
		return nil, err
	}
	if !chargeState.Original || chargeState.AdjustedMinor < 0 {
		return nil, core.E("allocate_original_charge", 409)
	}
	var patient string
	if err = tx.QueryRowContext(ctx, "SELECT patient_id FROM payments WHERE id=?", payment).Scan(&patient); err != nil {
		return nil, err
	}
	payRoot, err := canonicalPatient(ctx, tx, patient)
	if err != nil {
		return nil, err
	}
	chargeRoot, err := canonicalPatient(ctx, tx, chargeState.PatientID)
	if err != nil {
		return nil, err
	}
	if payRoot != chargeRoot {
		return nil, core.E("allocation_patient_mismatch", 400)
	}
	if amount > 0 {
		held, err := heldCredit(ctx, tx, payment)
		if err != nil {
			return nil, err
		}
		available := balance.UnallocatedMinor - held
		if advanceID != "" {
			var pledged int64
			err = tx.QueryRowContext(ctx, `SELECT a.amount_minor FROM appointment_advances a JOIN charges c ON c.appointment_id=a.appointment_id JOIN visits v ON v.id=c.visit_id AND v.appointment_id=a.appointment_id WHERE a.id=? AND a.payment_id=? AND a.state='held' AND c.id=? AND c.original_id IS NULL AND c.description='consultation'`, advanceID, payment, charge).Scan(&pledged)
			if err != nil {
				return nil, err
			}
			if amount > pledged {
				return nil, core.E("allocation_exceeds_payment_credit", 409)
			}
			available += pledged
		} else {
			reserved, err := pendingRefundCredit(ctx, tx, payment)
			if err != nil {
				return nil, err
			}
			available -= reserved
		}
		if amount > available {
			return nil, core.E("allocation_exceeds_payment_credit", 409)
		}
		if amount > chargeState.OutstandingMinor {
			return nil, core.E("allocation_exceeds_charge_balance", 409)
		}
	} else {
		var pair int64
		if err = tx.QueryRowContext(ctx, "SELECT COALESCE(SUM(amount_minor),0) FROM payment_allocations WHERE payment_id=? AND charge_id=?", payment, charge).Scan(&pair); err != nil {
			return nil, err
		}
		if -amount > pair {
			return nil, core.E("allocation_release_exceeds_pair", 409)
		}
	}
	id := core.ID()
	if _, err = tx.ExecContext(ctx, "INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES(?,?,?,?,?,?,?)", id, payment, charge, amount, reason, core.ActorFrom(ctx).ID, s.stamp()); err != nil {
		return nil, err
	}
	if amount < 0 {
		if err = s.reconcileAllocatedAdvancesTx(ctx, tx, payment, charge, reason); err != nil {
			return nil, err
		}
	}
	var appointment string
	if err = tx.QueryRowContext(ctx, `SELECT COALESCE(appointment_id,'') FROM charges WHERE id=?`, charge).Scan(&appointment); err != nil {
		return nil, err
	}
	if appointment != "" {
		if err = s.advanceEventTx(ctx, tx, appointment); err != nil {
			return nil, err
		}
	}
	return one(ctx, tx, "SELECT * FROM payment_allocations WHERE id=?", id)
}
func (s *Service) autoAllocateVisit(ctx context.Context, tx *sql.Tx, payment, visit string) error {
	if visit == "" {
		return nil
	}
	var charge string
	err := tx.QueryRowContext(ctx, "SELECT id FROM charges WHERE visit_id=? AND description='consultation' AND original_id IS NULL", visit).Scan(&charge)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	p, err := paymentBalance(ctx, tx, payment)
	if err != nil {
		return err
	}
	c, err := balanceCharge(ctx, tx, charge)
	if err != nil {
		return err
	}
	held, err := heldCredit(ctx, tx, payment)
	if err != nil {
		return err
	}
	amount := p.UnallocatedMinor - held
	if amount > c.OutstandingMinor {
		amount = c.OutstandingMinor
	}
	if amount <= 0 {
		return nil
	}
	_, err = s.allocation(ctx, tx, payment, charge, amount, "Automatic allocation to this visit's consultation charge")
	return err
}
func (s *Service) releaseRefundAllocations(ctx context.Context, tx *sql.Tx, payment, refund string, amount int64, reason string) error {
	state, err := paymentBalance(ctx, tx, payment)
	if err != nil {
		return err
	}
	excess := state.AllocatedMinor - (state.NetPaymentMinor - amount)
	if excess <= 0 {
		return nil
	}
	pairs, err := rows(ctx, tx, "SELECT charge_id,SUM(amount_minor) AS balance,MAX(rowid) AS last_order FROM payment_allocations WHERE payment_id=? GROUP BY charge_id HAVING SUM(amount_minor)>0 ORDER BY last_order DESC,charge_id", payment)
	if err != nil {
		return err
	}
	for _, pair := range pairs {
		release := pair["balance"].(int64)
		if release > excess {
			release = excess
		}
		if _, err = s.allocation(ctx, tx, payment, pair["chargeId"].(string), -release, "Refund "+refund+": "+reason); err != nil {
			return err
		}
		excess -= release
		if excess == 0 {
			return nil
		}
	}
	return core.E("allocation_reconciliation_required", 409)
}
func (s *Service) releaseChargeAllocations(ctx context.Context, tx *sql.Tx, charge, adjustment, reason string) error {
	state, err := balanceCharge(ctx, tx, charge)
	if err != nil {
		return err
	}
	excess := state.AllocatedMinor - state.AdjustedMinor
	if excess <= 0 {
		return nil
	}
	pairs, err := rows(ctx, tx, "SELECT payment_id,SUM(amount_minor) AS balance,MAX(rowid) AS last_order FROM payment_allocations WHERE charge_id=? GROUP BY payment_id HAVING SUM(amount_minor)>0 ORDER BY last_order DESC,payment_id", charge)
	if err != nil {
		return err
	}
	for _, pair := range pairs {
		release := pair["balance"].(int64)
		if release > excess {
			release = excess
		}
		if _, err = s.allocation(ctx, tx, pair["paymentId"].(string), charge, -release, "Charge adjustment "+adjustment+": "+reason); err != nil {
			return err
		}
		excess -= release
		if excess == 0 {
			return nil
		}
	}
	return core.E("allocation_reconciliation_required", 409)
}
