package clinic

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
)

type VisitRefundPayment struct {
	PaymentID       string `json:"paymentId"`
	Method          string `json:"method"`
	Reference       string `json:"reference"`
	PaidMinor       int64  `json:"paidMinor"`
	RefundableMinor int64  `json:"refundableMinor"`
}
type VisitRefundOptions struct {
	VisitID         string               `json:"visitId"`
	PatientID       string               `json:"patientId"`
	FeeMinor        int64                `json:"feeMinor"`
	PaidMinor       int64                `json:"paidMinor"`
	RefundableMinor int64                `json:"refundableMinor"`
	Payments        []VisitRefundPayment `json:"payments"`
}

func visitRefundPatient(ctx context.Context, q queryer, visit string) (string, error) {
	var patient string
	err := q.QueryRowContext(ctx, "SELECT patient_id FROM visits WHERE id=?", visit).Scan(&patient)
	if errors.Is(err, sql.ErrNoRows) {
		return "", core.E("not_found", 404)
	}
	return patient, err
}

// A visit refund follows its consultation allocation, including a receipt whose
// original anchor is another visit. Family credit alone is never a visit payment.
func visitRefundOptions(ctx context.Context, q queryer, visit, excludeRefund string) (VisitRefundOptions, error) {
	out := VisitRefundOptions{VisitID: visit, Payments: []VisitRefundPayment{}}
	var err error
	if out.PatientID, err = visitRefundPatient(ctx, q, visit); err != nil {
		return out, err
	}
	if err := q.QueryRowContext(ctx, `SELECT COALESCE(SUM(c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)),0) FROM charges c WHERE c.visit_id=? AND c.original_id IS NULL AND c.description='consultation'`, visit).Scan(&out.FeeMinor); err != nil {
		return out, err
	}
	payments, err := rows(ctx, q, `SELECT p.id,p.method,p.reference,
 COALESCE((SELECT SUM(a.amount_minor) FROM payment_allocations a JOIN charges c ON c.id=a.charge_id WHERE a.payment_id=p.id AND c.visit_id=? AND c.original_id IS NULL AND c.description='consultation'),0) AS visit_allocated
 FROM payments p WHERE EXISTS(SELECT 1 FROM payment_allocations a JOIN charges c ON c.id=a.charge_id WHERE a.payment_id=p.id AND c.visit_id=? AND c.original_id IS NULL AND c.description='consultation') ORDER BY p.created_at,p.id LIMIT 5001`, visit, visit)
	if err != nil {
		return out, err
	}
	if len(payments) > 5000 {
		return out, core.E("report_too_large_narrow_dates", 422)
	}
	for _, p := range payments {
		id := p["id"].(string)
		paid := max(int64(0), p["visitAllocated"].(int64))
		if paid == 0 {
			continue
		}
		capacity, err := refundCapacity(ctx, q, id, excludeRefund, true)
		if err != nil {
			return out, err
		}
		var pending int64
		if err = q.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_minor),0) FROM refunds WHERE payment_id=? AND visit_id=? AND id<>? AND status IN ('requested','approved')`, id, visit, excludeRefund).Scan(&pending); err != nil {
			return out, err
		}
		available := max(int64(0), min(paid-pending, capacity))
		item := VisitRefundPayment{PaymentID: id, Method: p["method"].(string), Reference: p["reference"].(string), PaidMinor: paid, RefundableMinor: available}
		out.Payments = append(out.Payments, item)
		out.PaidMinor += paid
		out.RefundableMinor += available
	}
	// A fee already returned through the registration workflow cannot become
	// refundable again when a historical receipt is subsequently allocated.
	var registrationRefunded int64
	if err = q.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_minor-ledger_minor),0) FROM reception_refunds WHERE scope_id=(SELECT COALESCE(appointment_id,id) FROM visits WHERE id=?)`, visit).Scan(&registrationRefunded); err != nil {
		return out, err
	}
	for i := range out.Payments {
		reserved := min(registrationRefunded, out.Payments[i].RefundableMinor)
		out.Payments[i].RefundableMinor -= reserved
		out.RefundableMinor -= reserved
		registrationRefunded -= reserved
		if registrationRefunded == 0 {
			break
		}
	}
	return out, nil
}

func (s *Service) visitRefundOptions(w http.ResponseWriter, r *http.Request) {
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	out, err := visitRefundOptions(r.Context(), tx, r.PathValue("id"), "")
	core.Handle(w, r, out, err)
}

func (s *Service) requestVisitRefund(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind        string `json:"kind"`
		AmountMinor int64  `json:"amountMinor"`
		Reason      string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	visit := r.PathValue("id")
	r = r.WithContext(financeAuthority(r.Context(), "refunds.request", func(tx *sql.Tx) error {
		_, err := visitRefundPatient(r.Context(), tx, visit)
		return err
	}))
	s.command(w, r, "refund.visit.request", visit, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Reason) || (in.Kind != "full" && in.Kind != "partial") || !money(in.AmountMinor) {
			return nil, core.E("invalid_input", 400)
		}
		options, err := visitRefundOptions(r.Context(), tx, visit, "")
		if err != nil {
			return nil, err
		}
		amount := in.AmountMinor
		if amount > options.RefundableMinor || (in.Kind == "full" && amount != options.RefundableMinor) {
			return nil, core.E("refund_exceeds_payment", 409)
		}
		group := core.ID()
		remaining := amount
		requests := []map[string]any{}
		for _, payment := range options.Payments {
			part := min(remaining, payment.RefundableMinor)
			if part <= 0 {
				continue
			}
			id := group
			if len(requests) > 0 {
				id = core.ID()
			}
			_, err = tx.ExecContext(r.Context(), `INSERT INTO refunds(id,payment_id,visit_id,request_group_id,amount_minor,reason,requested_by,created_at) VALUES(?,?,?,?,?,?,?,?)`, id, payment.PaymentID, visit, group, part, in.Reason, core.ActorFrom(r.Context()).ID, s.stamp())
			if err != nil {
				return nil, err
			}
			requests = append(requests, map[string]any{"id": id, "paymentId": payment.PaymentID, "visitId": visit, "amountMinor": part, "status": "requested", "version": 1})
			remaining -= part
			if remaining == 0 {
				break
			}
		}
		if remaining != 0 {
			return nil, core.E("refund_exceeds_payment", 409)
		}
		return map[string]any{"id": group, "visitId": visit, "patientId": options.PatientID, "amountMinor": amount, "status": "requested", "requests": requests}, nil
	})
}

func (s *Service) visitRefundRequests(w http.ResponseWriter, r *http.Request) {
	visit := r.PathValue("id")
	patient, err := visitRefundPatient(r.Context(), s.E.DB, visit)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	where := "visit_id=? AND request_group_id IS NOT NULL"
	args := []any{visit}
	if id := r.URL.Query().Get("requestGroupId"); id != "" {
		where += " AND request_group_id=?"
		args = append(args, id)
	}
	groups, err := pageRows(w, r, s.E.DB, "SELECT request_group_id AS id,visit_id,SUM(amount_minor) AS amount_minor,MIN(created_at) AS created_at FROM refunds WHERE "+where+" GROUP BY request_group_id,visit_id ORDER BY MIN(created_at) DESC,request_group_id DESC", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	// One read for the page's requests instead of one per group.
	byGroup := map[string][]map[string]any{}
	if len(groups) > 0 {
		groupArgs := []any{visit}
		for _, group := range groups {
			groupArgs = append(groupArgs, group["id"])
		}
		all, err := rows(r.Context(), s.E.DB, "SELECT * FROM refunds WHERE visit_id=? AND request_group_id IN ("+strings.TrimSuffix(strings.Repeat("?,", len(groups)), ",")+") ORDER BY created_at,id", groupArgs...)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		for _, request := range all {
			id, _ := request["requestGroupId"].(string)
			byGroup[id] = append(byGroup[id], request)
		}
	}
	for _, group := range groups {
		id, _ := group["id"].(string)
		requests := byGroup[id]
		if requests == nil {
			requests = []map[string]any{}
		}
		group["patientId"] = patient
		group["requests"] = requests
		group["version"] = int64(1)
		status := ""
		for _, request := range requests {
			current := request["status"].(string)
			if status == "" {
				status = current
			} else if status != current {
				status = "mixed"
			}
		}
		group["status"] = status
	}
	core.Reply(w, 200, groups)
}

func (s *Service) releaseVisitRefundAllocations(ctx context.Context, tx *sql.Tx, payment, visit, refund string, amount int64, reason string) error {
	options, err := visitRefundOptions(ctx, tx, visit, refund)
	if err != nil {
		return err
	}
	var available int64
	for _, p := range options.Payments {
		if p.PaymentID == payment {
			available = p.RefundableMinor
		}
	}
	if amount > available {
		return core.E("refund_exceeds_payment", 409)
	}
	pairs, err := rows(ctx, tx, `SELECT a.charge_id,SUM(a.amount_minor) AS balance FROM payment_allocations a JOIN charges c ON c.id=a.charge_id WHERE a.payment_id=? AND c.visit_id=? AND c.original_id IS NULL AND c.description='consultation' GROUP BY a.charge_id HAVING SUM(a.amount_minor)>0 ORDER BY a.charge_id`, payment, visit)
	if err != nil {
		return err
	}
	for _, pair := range pairs {
		release := min(amount, pair["balance"].(int64))
		if release <= 0 {
			continue
		}
		if _, err = s.allocation(ctx, tx, payment, pair["chargeId"].(string), -release, "Refund "+refund+": "+reason); err != nil {
			return err
		}
		amount -= release
		if amount == 0 {
			break
		}
	}
	return nil
}
