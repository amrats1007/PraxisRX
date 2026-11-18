package clinic

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

// Reception records payment methods without manufacturing receipts. Refunds of
// those fees are append-only registration records. Existing collected payments
// still use the ledger and release only this visit's allocations/booking advance.
type receptionRefundState struct {
	ScopeID         string               `json:"-"`
	AppointmentID   string               `json:"appointmentId"`
	VisitID         string               `json:"visitId"`
	PatientID       string               `json:"patientId"`
	PatientName     string               `json:"patientName"`
	PatientNumber   int64                `json:"patientNumber"`
	VisitType       string               `json:"visitType"`
	Priority        string               `json:"priority"`
	Source          string               `json:"source"`
	Status          string               `json:"status"`
	SlotAt          string               `json:"slotAt"`
	PaymentMode     string               `json:"paymentMode"`
	TransferType    string               `json:"transferType"`
	PaymentLabelAr  string               `json:"paymentLabelAr"`
	PaymentLabelEn  string               `json:"paymentLabelEn"`
	FeeMinor        int64                `json:"feeMinor"`
	RefundedMinor   int64                `json:"refundedMinor"`
	RefundableMinor int64                `json:"refundableMinor"`
	Snapshot        string               `json:"snapshot"`
	Refunds         []map[string]any     `json:"refunds"`
	Payments        []VisitRefundPayment `json:"-"`
	Ledger          bool                 `json:"-"`
}

func readReceptionRefund(ctx context.Context, q queryer, kind, id string) (receptionRefundState, error) {
	out := receptionRefundState{Refunds: []map[string]any{}, Payments: []VisitRefundPayment{}}
	var version, appointmentVersion int64
	var err error
	switch kind {
	case "visits":
		err = q.QueryRowContext(ctx, `SELECT COALESCE(v.appointment_id,''),v.id,v.patient_id,p.name,n.number,v.visit_type,v.priority,COALESCE(reg.source,a.source,'walk-in'),v.status,v.arrived_at,COALESCE(a.price_minor,0),COALESCE(pc.payment_mode,''),COALESCE(pc.transfer_type,''),COALESCE(pc.payment_label_ar,''),COALESCE(pc.payment_label_en,''),v.version,COALESCE(a.version,0) FROM visits v JOIN patients p ON p.id=v.patient_id JOIN patient_numbers n ON n.patient_id=p.id LEFT JOIN appointments a ON a.id=v.appointment_id LEFT JOIN visit_registration reg ON reg.visit_id=v.id LEFT JOIN appointment_payment_choices pc ON pc.appointment_id=a.id WHERE v.id=?`, id).Scan(&out.AppointmentID, &out.VisitID, &out.PatientID, &out.PatientName, &out.PatientNumber, &out.VisitType, &out.Priority, &out.Source, &out.Status, &out.SlotAt, &out.FeeMinor, &out.PaymentMode, &out.TransferType, &out.PaymentLabelAr, &out.PaymentLabelEn, &version, &appointmentVersion)
	case "appointments":
		err = q.QueryRowContext(ctx, `SELECT a.id,COALESCE(v.id,''),a.patient_id,p.name,n.number,a.visit_type,COALESCE(v.priority,a.priority),COALESCE(reg.source,a.source),COALESCE(v.status,a.status),CASE WHEN a.start_at<>'' THEN a.start_at ELSE a.created_at END,a.price_minor,COALESCE(pc.payment_mode,''),COALESCE(pc.transfer_type,''),COALESCE(pc.payment_label_ar,''),COALESCE(pc.payment_label_en,''),COALESCE(v.version,0),a.version FROM appointments a JOIN patients p ON p.id=a.patient_id JOIN patient_numbers n ON n.patient_id=p.id LEFT JOIN visits v ON v.appointment_id=a.id LEFT JOIN visit_registration reg ON reg.visit_id=v.id LEFT JOIN appointment_payment_choices pc ON pc.appointment_id=a.id WHERE a.id=?`, id).Scan(&out.AppointmentID, &out.VisitID, &out.PatientID, &out.PatientName, &out.PatientNumber, &out.VisitType, &out.Priority, &out.Source, &out.Status, &out.SlotAt, &out.FeeMinor, &out.PaymentMode, &out.TransferType, &out.PaymentLabelAr, &out.PaymentLabelEn, &version, &appointmentVersion)
	default:
		return out, core.E("not_found", 404)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return out, core.E("not_found", 404)
	}
	if err != nil {
		return out, err
	}
	if out.Status != "waiting" && out.Status != "in_room" && out.Status != "post_consultation" && out.Status != "cancelled" && out.Status != "scheduled" && out.Status != "confirmed" {
		return out, core.E("conflict", 409)
	}
	out.ScopeID = out.AppointmentID
	if out.ScopeID == "" {
		out.ScopeID = out.VisitID
	}
	var metadataRefunds, totalRefunds int64
	if err = q.QueryRowContext(ctx, `SELECT COALESCE(SUM(amount_minor),0),COALESCE(SUM(amount_minor-ledger_minor),0) FROM reception_refunds WHERE scope_id=?`, out.ScopeID).Scan(&totalRefunds, &metadataRefunds); err != nil {
		return out, err
	}
	// The first refund fixes the original paid fee; subsequent fee edits cannot
	// replenish a refunded balance.
	var originalFee int64
	var originalMode, originalTransfer, originalLabelAr, originalLabelEn string
	err = q.QueryRowContext(ctx, `SELECT fee_minor,payment_mode,transfer_type,payment_label_ar,payment_label_en FROM reception_refunds WHERE scope_id=? ORDER BY created_at,id LIMIT 1`, out.ScopeID).Scan(&originalFee, &originalMode, &originalTransfer, &originalLabelAr, &originalLabelEn)
	hasOriginalFee := err == nil
	if err == nil {
		out.FeeMinor = originalFee
		if out.PaymentMode == "" {
			out.PaymentMode, out.TransferType = originalMode, originalTransfer
			out.PaymentLabelAr, out.PaymentLabelEn = originalLabelAr, originalLabelEn
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return out, err
	}
	var ledgerCount int64
	if err = q.QueryRowContext(ctx, `SELECT (SELECT COUNT(*) FROM charges WHERE visit_id=? AND original_id IS NULL AND description='consultation')+(SELECT COUNT(*) FROM appointment_advances WHERE appointment_id=?)`, out.VisitID, out.AppointmentID).Scan(&ledgerCount); err != nil {
		return out, err
	}
	out.Ledger = ledgerCount > 0
	var legacyReserved, legacyExecuted int64
	if err = q.QueryRowContext(ctx, `SELECT COALESCE(SUM(CASE WHEN status IN ('requested','approved','executed') THEN amount_minor ELSE 0 END),0),COALESCE(SUM(CASE WHEN status='executed' THEN amount_minor ELSE 0 END),0) FROM refunds r WHERE r.visit_id=? AND NOT EXISTS(SELECT 1 FROM reception_refunds x WHERE x.id=r.request_group_id)`, out.VisitID).Scan(&legacyReserved, &legacyExecuted); err != nil {
		return out, err
	}
	out.RefundedMinor = totalRefunds + legacyExecuted
	out.RefundableMinor = max(int64(0), out.FeeMinor-totalRefunds-legacyReserved)
	if out.Ledger {
		var available int64
		if out.VisitID != "" {
			paid, e := visitRefundOptions(ctx, q, out.VisitID, "")
			if e != nil {
				return out, e
			}
			out.Payments = paid.Payments
			available = paid.RefundableMinor
			if out.AppointmentID == "" && !hasOriginalFee {
				out.FeeMinor = paid.FeeMinor
				out.RefundableMinor = max(int64(0), out.FeeMinor-totalRefunds-legacyReserved)
			}
		}
		// Before attendance, only funds held for this booking are refundable.
		if out.VisitID == "" {
			payments, e := rows(ctx, q, `SELECT p.id,p.method,p.reference,SUM(a.amount_minor) AS held FROM appointment_advances a JOIN payments p ON p.id=a.payment_id WHERE a.appointment_id=? AND a.state='held' GROUP BY p.id ORDER BY p.created_at,p.id`, out.AppointmentID)
			if e != nil {
				return out, e
			}
			for _, p := range payments {
				capacity, e := refundCapacity(ctx, q, p["id"].(string), "", true)
				if e != nil {
					return out, e
				}
				part := max(int64(0), min(p["held"].(int64), capacity))
				out.Payments = append(out.Payments, VisitRefundPayment{PaymentID: p["id"].(string), Method: p["method"].(string), Reference: p["reference"].(string), PaidMinor: p["held"].(int64), RefundableMinor: part})
				available += part
			}
		}
		// Visit options already reserve registration refunds. Booking advances
		// have not passed through that projection yet.
		if out.VisitID == "" {
			available = max(int64(0), available-metadataRefunds)
		}
		out.RefundableMinor = min(out.RefundableMinor, available)
		if out.PaymentMode == "" && len(out.Payments) > 0 {
			out.PaymentMode = out.Payments[0].Method
			for _, payment := range out.Payments {
				if payment.Method != out.PaymentMode {
					out.PaymentMode = "mixed"
					break
				}
			}
		}
	} else if !config.IsPaidRegistrationChoice(out.PaymentMode) {
		out.RefundableMinor = 0
	}
	out.Refunds, err = rows(ctx, q, `SELECT id,kind,amount_minor,payment_mode,transfer_type,payment_label_ar,payment_label_en,reason,created_at,'executed' AS status FROM reception_refunds WHERE scope_id=? ORDER BY created_at DESC,id DESC LIMIT 200`, out.ScopeID)
	if err != nil {
		return out, err
	}
	hash := sha256.Sum256([]byte(core.JSON([]any{out.ScopeID, version, appointmentVersion, out.FeeMinor, out.PaymentMode, out.TransferType, out.PaymentLabelAr, out.PaymentLabelEn, out.RefundedMinor, out.RefundableMinor, out.Payments})))
	out.Snapshot = hex.EncodeToString(hash[:])
	return out, nil
}

func (s *Service) receptionRefundOptions(w http.ResponseWriter, r *http.Request) {
	tx, err := s.E.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	out, err := readReceptionRefund(r.Context(), tx, r.PathValue("kind"), r.PathValue("id"))
	if err == nil && r.URL.Query().Get("refundId") != "" {
		out.Refunds, err = rows(r.Context(), tx, `SELECT id,kind,amount_minor,payment_mode,transfer_type,payment_label_ar,payment_label_en,reason,created_at,'executed' AS status FROM reception_refunds WHERE scope_id=? AND id=?`, out.ScopeID, r.URL.Query().Get("refundId"))
	}
	core.Handle(w, r, out, err)
}

func (s *Service) executeReceptionRefund(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Kind        string `json:"kind"`
		AmountMinor int64  `json:"amountMinor"`
		Reason      string `json:"reason"`
		Snapshot    string `json:"snapshot"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	kind, id := r.PathValue("kind"), r.PathValue("id")
	initial, err := readReceptionRefund(r.Context(), s.E.DB, kind, id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	// Stored authority is checked before both writes and immutable receipt replay.
	r = r.WithContext(financeAuthority(r.Context(), "refunds.execute", func(tx *sql.Tx) error { _, err := readReceptionRefund(r.Context(), tx, kind, id); return err }))
	s.command(w, r, "refund.reception.execute", initial.ScopeID, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if (in.Kind != "full" && in.Kind != "partial") || !money(in.AmountMinor) || !required(in.Reason) || len(in.Reason) > 2000 || in.Snapshot == "" {
			return nil, core.E("invalid_input", 400)
		}
		options, err := readReceptionRefund(ctx, tx, kind, id)
		if err != nil {
			return nil, err
		}
		if in.Snapshot != options.Snapshot {
			return nil, core.E("version_conflict", 409)
		}
		// A partial refund must leave something refundable; the whole remainder is a full refund.
		if in.AmountMinor > options.RefundableMinor || (in.Kind == "full" && in.AmountMinor != options.RefundableMinor) || (in.Kind == "partial" && in.AmountMinor >= options.RefundableMinor) {
			return nil, core.E("refund_exceeds_payment", 409)
		}
		group := core.ID()
		actor := core.ActorFrom(ctx).ID
		var ledgerMinor int64
		if options.Ledger {
			remaining := in.AmountMinor
			for _, payment := range options.Payments {
				part := min(remaining, payment.RefundableMinor)
				if part <= 0 {
					continue
				}
				if payment.Method == "cash" {
					var opened int
					if err = tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM register_sessions WHERE closed_at IS NULL`).Scan(&opened); err != nil {
						return nil, err
					}
					if opened != 1 {
						return nil, core.E("register_closed", 409)
					}
				}
				refund := core.ID()
				if _, err = tx.ExecContext(ctx, `INSERT INTO refunds(id,payment_id,visit_id,request_group_id,amount_minor,reason,status,requested_by,created_at) VALUES(?,?,?,?,?,?,'requested',?,?)`, refund, payment.PaymentID, nullable(options.VisitID), group, part, in.Reason, actor, s.stamp()); err != nil {
					return nil, err
				}
				if options.VisitID != "" {
					if err = s.releaseVisitRefundAllocations(ctx, tx, payment.PaymentID, options.VisitID, refund, part, in.Reason); err != nil {
						return nil, err
					}
				} else {
					links, e := rows(ctx, tx, `SELECT id,amount_minor FROM appointment_advances WHERE appointment_id=? AND payment_id=? AND state='held' ORDER BY created_at,id`, options.AppointmentID, payment.PaymentID)
					if e != nil {
						return nil, e
					}
					left := part
					for _, link := range links {
						amount := link["amountMinor"].(int64)
						release := min(amount, left)
						amount -= release
						state := "held"
						if amount == 0 {
							state = "released"
						}
						if err = s.transitionAdvanceTx(ctx, tx, link["id"].(string), amount, state, "Refund "+refund+": "+in.Reason); err != nil {
							return nil, err
						}
						left -= release
						if left == 0 {
							break
						}
					}
				}
				if _, err = tx.ExecContext(ctx, `UPDATE refunds SET status='executed',executed_by=?,executed_at=?,reference=?,version=version+1 WHERE id=?`, actor, s.stamp(), "Reception refund "+group, refund); err != nil {
					return nil, err
				}
				ledgerMinor += part
				remaining -= part
				if remaining == 0 {
					break
				}
			}
			if remaining != 0 {
				return nil, core.E("refund_exceeds_payment", 409)
			}
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO reception_refunds(id,scope_id,appointment_id,visit_id,patient_id,fee_minor,payment_mode,transfer_type,payment_label_ar,payment_label_en,kind,amount_minor,ledger_minor,reason,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, group, options.ScopeID, nullable(options.AppointmentID), nullable(options.VisitID), options.PatientID, options.FeeMinor, options.PaymentMode, options.TransferType, options.PaymentLabelAr, options.PaymentLabelEn, in.Kind, in.AmountMinor, ledgerMinor, in.Reason, actor, s.stamp())
		return map[string]any{"id": group, "appointmentId": options.AppointmentID, "visitId": options.VisitID, "patientId": options.PatientID, "amountMinor": in.AmountMinor, "status": "executed"}, err
	})
}
