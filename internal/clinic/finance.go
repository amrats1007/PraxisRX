package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func (s *Service) registerFinance(mux *http.ServeMux, mw core.Middleware) {
	s.route(mux, mw, "GET", "staff/reception/{kind}/{id}/refund-options", "refunds.execute", false, s.receptionRefundOptions)
	s.route(mux, mw, "POST", "staff/reception/{kind}/{id}/refunds", "refunds.execute", false, s.executeReceptionRefund)
	s.route(mux, mw, "GET", "staff/visits/{id}/refund-options", "refunds.request", false, s.visitRefundOptions)
	s.route(mux, mw, "GET", "staff/visits/{id}/refund-requests", "refunds.request", false, s.visitRefundRequests)
	s.route(mux, mw, "POST", "staff/visits/{id}/refund-requests", "refunds.request", false, s.requestVisitRefund)
	s.route(mux, mw, "POST", "staff/appointments/{id}/advance-payments", "payments.record", false, s.advancePayment)
	s.route(mux, mw, "GET", "staff/appointments/{id}/advance-payments", paymentProofRead, false, s.advanceProof)
	s.route(mux, mw, "GET", "staff/register/{id}", "payments.record|refunds.execute", false, s.registerProof)
	const financeRead = "payments.record|payments.verify|refunds.request|refunds.approve|refunds.execute"
	for _, portal := range []string{"staff", "guardian"} {
		guardian := portal == "guardian"
		s.route(mux, mw, "GET", portal+"/financial-summary", financeRead, guardian, s.financialSummary)
		for _, resource := range []string{"payments", "transfer-reports"} {
			resource := resource
			table := resource
			if table == "transfer-reports" {
				table = "payment_reports"
			}
			permission := financeRead
			if resource == "transfer-reports" {
				permission = "payments.record|payments.verify"
			}
			s.route(mux, mw, "GET", portal+"/"+resource, permission, guardian, func(w http.ResponseWriter, r *http.Request) { s.financeList(w, r, table, guardian) })
		}
		s.route(mux, mw, "POST", portal+"/transfer-reports", "payments.record", guardian, s.transferReport)
	}
	s.route(mux, mw, "GET", "staff/charges", financeRead, false, func(w http.ResponseWriter, r *http.Request) { s.financeList(w, r, "charges", false) })
	s.route(mux, mw, "POST", "staff/charges/{id}/adjust", "payments.record", false, s.adjustCharge)
	s.route(mux, mw, "GET", "guardian/charges", "payments.record", true, func(w http.ResponseWriter, r *http.Request) { s.financeList(w, r, "charges", true) })
	s.route(mux, mw, "GET", "guardian/refunds", "refunds.request", true, s.guardianRefunds)
	s.route(mux, mw, "POST", "guardian/refunds", "refunds.request", true, s.refund)
	s.route(mux, mw, "POST", "staff/payments/cash", "payments.record", false, s.cash)
	s.route(mux, mw, "GET", "staff/payments/{id}/allocations", financeRead, false, s.getAllocations)
	s.route(mux, mw, "POST", "staff/payments/{id}/allocations", "payments.record", false, s.allocatePayment)
	for _, action := range []string{"verify", "reject"} {
		action := action
		s.route(mux, mw, "POST", "staff/transfer-reports/{id}/"+action, "payments.verify", false, func(w http.ResponseWriter, r *http.Request) { s.reviewTransfer(w, r, action) })
	}
	s.route(mux, mw, "GET", "staff/refunds", "refunds.request|refunds.approve|refunds.execute", false, func(w http.ResponseWriter, r *http.Request) {
		where, args := "1=1", []any{}
		if p := r.URL.Query().Get("paymentId"); p != "" {
			where = "r.payment_id=?"
			args = append(args, p)
		}
		if p := r.URL.Query().Get("patientId"); p != "" {
			root, err := staffFamilyRoot(r.Context(), s.E.DB, p)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			where += " AND r.patient_id IN " + staffPatientFamily
			args = append(args, root)
		}
		out, err := pageRows(w, r, s.E.DB, `SELECT r.* FROM (
 SELECT r.id,r.payment_id,r.visit_id,r.request_group_id,r.amount_minor,r.reason,r.status,r.requested_by,r.approved_by,r.approved_at,r.executed_by,r.executed_at,r.reference,r.version,r.created_at,p.patient_id,'ledger' AS source FROM refunds r JOIN payments p ON p.id=r.payment_id
 UNION ALL SELECT id,NULL,visit_id,NULL,amount_minor,reason,'executed',actor_id,NULL,NULL,actor_id,created_at,'',1,created_at,patient_id,'registration' FROM reception_refunds WHERE ledger_minor=0
 ) r WHERE `+where+" ORDER BY r.created_at DESC,r.id DESC", args...)
		core.Handle(w, r, out, err)
	})
	s.route(mux, mw, "POST", "staff/refunds", "refunds.request", false, s.refund)
	for _, action := range []string{"approve", "reject", "execute"} {
		action := action
		perm := "refunds.approve"
		if action == "execute" {
			perm = "refunds.execute"
		}
		s.route(mux, mw, "POST", "staff/refunds/{id}/"+action, perm, false, func(w http.ResponseWriter, r *http.Request) { s.changeRefund(w, r, action) })
	}
	s.route(mux, mw, "GET", "staff/register", "payments.record|refunds.execute", false, func(w http.ResponseWriter, r *http.Request) {
		out, err := rows(r.Context(), s.E.DB, "SELECT * FROM register_sessions WHERE closed_at IS NULL")
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		var result any
		if len(out) > 0 {
			result = out[0]
		}
		core.Reply(w, 200, result)
	})
	s.route(mux, mw, "POST", "staff/register/open", "payments.record", false, s.openRegister)
	s.route(mux, mw, "POST", "staff/register/{id}/close", "payments.record", false, s.closeRegister)
}
func (s *Service) financeList(w http.ResponseWriter, r *http.Request, table string, guardian bool) {
	if !guardian && table == "payment_reports" && r.URL.Query().Get("appointmentId") != "" {
		s.bookingReportProof(w, r)
		return
	}
	where, args := "1=1", []any{}
	p := r.URL.Query().Get("patientId")
	if guardian {
		a := core.ActorFrom(r.Context())
		if p != "" {
			if err := binding(r.Context(), s.E.DB, a, p); err != nil {
				core.Fail(w, r, err)
				return
			}
			where = "patient_id=?"
			args = append(args, p)
		} else {
			where = "patient_id IN (SELECT patient_id FROM bindings WHERE guardian_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')"
			args = append(args, a.ID)
		}
		if table == "payment_reports" {
			where += " AND created_by=?"
			args = append(args, a.ID)
		}
	} else if p != "" {
		root, err := staffFamilyRoot(r.Context(), s.E.DB, p)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		where = "patient_id IN " + staffPatientFamily
		args = append(args, root)
	}
	if visit := r.URL.Query().Get("visitId"); visit != "" {
		where += " AND visit_id=?"
		args = append(args, visit)
	}
	columns := "*"
	if !guardian && table == "payment_reports" {
		columns = "payment_reports.*,(SELECT l.appointment_id FROM appointment_transfer_reports l WHERE l.report_id=payment_reports.id) AS appointment_id"
	}
	out, err := pageRows(w, r, s.E.DB, "SELECT "+columns+" FROM "+table+" WHERE "+where+" ORDER BY created_at DESC,id DESC", args...)
	if err == nil {
		for _, item := range out {
			if table == "payments" {
				state, stateErr := paymentBalance(r.Context(), s.E.DB, item["id"].(string))
				if stateErr != nil {
					core.Fail(w, r, stateErr)
					return
				}
				item["refundedMinor"] = state.RefundedMinor
				item["allocatedMinor"] = state.AllocatedMinor
				item["unallocatedMinor"] = state.UnallocatedMinor
			} else if table == "charges" && item["originalId"] == nil {
				state, stateErr := balanceCharge(r.Context(), s.E.DB, item["id"].(string))
				if stateErr != nil {
					core.Fail(w, r, stateErr)
					return
				}
				item["adjustedMinor"] = state.AdjustedMinor
				item["allocatedMinor"] = state.AllocatedMinor
				item["outstandingMinor"] = state.OutstandingMinor
			}
		}
	}
	if !guardian && table == "payment_reports" && err == nil {
		for _, x := range out {
			if x["appointmentId"] == nil {
				delete(x, "appointmentId")
			}
		}
	}
	if guardian {
		for _, x := range out {
			delete(x, "actorId")
			delete(x, "verifiedBy")
			delete(x, "createdBy")
		}
	}
	core.Handle(w, r, out, err)
}
func money(v int64) bool { return v > 0 && v <= 1000000000000 }
func (s *Service) cash(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PatientID   string `json:"patientId"`
		VisitID     string `json:"visitId"`
		AmountMinor int64  `json:"amountMinor"`
		Reference   string `json:"reference"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "payment.cash", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		if !money(in.AmountMinor) {
			return nil, core.E("invalid_input", 400)
		}
		if err := visitPatient(r.Context(), tx, in.PatientID, in.VisitID); err != nil {
			return nil, err
		}
		var n int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM register_sessions WHERE closed_at IS NULL").Scan(&n); err != nil {
			return nil, err
		}
		if n != 1 {
			return nil, core.E("register_closed", 409)
		}
		id := core.ID()
		_, err := tx.ExecContext(r.Context(), "INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,reference,actor_id,created_at) VALUES(?,?,?,'cash',?,?,?,?)", id, in.PatientID, nullable(in.VisitID), in.AmountMinor, in.Reference, core.ActorFrom(r.Context()).ID, s.stamp())
		if err == nil {
			err = s.autoAllocateVisit(r.Context(), tx, id, in.VisitID)
		}
		return map[string]any{"id": id}, err
	})
}
func channel(ctx context.Context, q queryer, id string) (map[string]any, error) {
	var raw string
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='paymentChannels'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.E("payment_channels_not_configured", 409)
	}
	if err != nil {
		return nil, err
	}
	var list []map[string]any
	if json.Unmarshal([]byte(raw), &list) != nil {
		return nil, core.E("payment_channels_invalid", 409)
	}
	for _, c := range list {
		if c["id"] == id && c["enabled"] == true {
			return c, nil
		}
	}
	return nil, core.E("payment_channel_unavailable", 400)
}

type legacyTransferReportInput struct {
	PatientID     string `json:"patientId"`
	VisitID       string `json:"visitId"`
	AmountMinor   int64  `json:"amountMinor"`
	ChannelID     string `json:"channelId"`
	Reference     string `json:"reference"`
	TransferredAt string `json:"transferredAt"`
	ProofID       string `json:"proofId"`
}
type staffTransferReportInput struct {
	legacyTransferReportInput
	AppointmentID      string `json:"appointmentId,omitempty"`
	AppointmentVersion *int64 `json:"appointmentVersion,omitempty"`
}

func (s *Service) transferReport(w http.ResponseWriter, r *http.Request) {
	var in staffTransferReportInput
	var payload any = &in
	if core.ActorFrom(r.Context()).Portal == "guardian" {
		payload = &in.legacyTransferReportInput
	}
	if err := core.Decode(r, payload); err != nil {
		core.Fail(w, r, err)
		return
	}

	if in.AppointmentID != "" || in.AppointmentVersion != nil {
		if core.ActorFrom(r.Context()).Portal != "staff" || in.AppointmentID == "" {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
		ctx := financeAuthority(r.Context(), "payments.create", func(tx *sql.Tx) error {
			if err := appointmentReportIdentity(r.Context(), tx, in.AppointmentID, in.PatientID, in.VisitID); err != nil {
				return err
			}
			if in.ProofID != "" {
				var n int
				if err := tx.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM attachments WHERE id=? AND patient_id=? AND uploaded_by=? AND record_id IS NULL AND test_order_id IS NULL AND thread_id IS NULL AND NOT EXISTS(SELECT 1 FROM external_result_files ef WHERE ef.attachment_id=attachments.id)`, in.ProofID, in.PatientID, core.ActorFrom(r.Context()).ID).Scan(&n); err != nil {
					return err
				}
				if n != 1 {
					return core.E("invalid_proof", 400)
				}
			}
			return nil
		})
		r = r.WithContext(ctx)
	}
	if in.ProofID != "" {
		r = r.WithContext(core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
			var n int
			if err := tx.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM attachments WHERE id=? AND patient_id=? AND uploaded_by=? AND record_id IS NULL AND test_order_id IS NULL AND thread_id IS NULL AND NOT EXISTS(SELECT 1 FROM external_result_files ef WHERE ef.attachment_id=attachments.id)`, in.ProofID, in.PatientID, core.ActorFrom(r.Context()).ID).Scan(&n); err != nil {
				return err
			}
			if n != 1 {
				return core.E("invalid_proof", 400)
			}
			return nil
		}))
	}
	s.command(w, r, "transfer.report", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		a := core.ActorFrom(ctx)
		if !money(in.AmountMinor) || !required(in.Reference) || len(in.Reference) > 200 {
			return nil, core.E("invalid_input", 400)
		}
		transferred, err := parseTime(in.TransferredAt)
		if err != nil {
			return nil, err
		}
		if transferred.After(s.E.Now()) {
			return nil, core.E("future_transfer", 400)
		}
		if err = visitPatient(ctx, tx, in.PatientID, in.VisitID); err != nil {
			return nil, err
		}
		if a.Portal == "guardian" {
			if err = binding(ctx, tx, a, in.PatientID); err != nil {
				return nil, err
			}
		}
		c, err := channel(ctx, tx, in.ChannelID)
		if err != nil {
			return nil, err
		}
		var n int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM payment_reports WHERE channel_id=? AND reference=? AND status<>'rejected'", in.ChannelID, in.Reference).Scan(&n); err != nil {
			return nil, err
		}
		if n != 0 {
			return nil, core.E("duplicate_transfer_reference", 409)
		}
		if in.ProofID != "" {
			if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM attachments WHERE id=? AND patient_id=? AND uploaded_by=? AND record_id IS NULL AND test_order_id IS NULL AND thread_id IS NULL AND NOT EXISTS(SELECT 1 FROM external_result_files ef WHERE ef.attachment_id=attachments.id)", in.ProofID, in.PatientID, a.ID).Scan(&n); err != nil {
				return nil, err
			}
			if n != 1 {
				return nil, core.E("invalid_proof", 400)
			}
		}

		if in.AppointmentID != "" {
			var status string
			var version int64
			if err = tx.QueryRowContext(ctx, `SELECT status,version FROM appointments WHERE id=?`, in.AppointmentID).Scan(&status, &version); err != nil {
				return nil, err
			}
			if status == "cancelled" {
				return nil, core.E("appointment_unavailable", 409)
			}
			if in.AppointmentVersion != nil && *in.AppointmentVersion != version {
				return nil, core.E("conflict", 409)
			}
		}
		id := core.ID()
		_, err = tx.ExecContext(ctx, "INSERT INTO payment_reports(id,patient_id,visit_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,proof_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)", id, in.PatientID, nullable(in.VisitID), in.AmountMinor, in.ChannelID, core.JSON(c), in.Reference, core.Time(transferred), nullable(in.ProofID), a.ID, s.stamp())
		if err == nil && in.AppointmentID != "" {
			err = s.linkAppointmentReportTx(ctx, tx, id, in.AppointmentID)
		}
		if err == nil && in.VisitID != "" && in.AppointmentID == "" {
			err = s.visitFinanceEventTx(ctx, tx, in.VisitID)
		}
		return map[string]any{"id": id}, err
	})
}
func (s *Service) reviewTransfer(w http.ResponseWriter, r *http.Request, action string) {
	var in struct {
		Reason string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")

	// Linked verification authority and immutable anchor checks also precede replay.
	var linked int
	if err := s.E.DB.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM appointment_transfer_reports WHERE report_id=?`, id).Scan(&linked); err != nil {
		core.Fail(w, r, err)
		return
	}
	if linked != 0 {
		ctx := financeAuthority(r.Context(), "payments.verify", func(tx *sql.Tx) error {
			var appointment, patient, visit string
			if err := tx.QueryRowContext(r.Context(), `SELECT l.appointment_id,r.patient_id,COALESCE(r.visit_id,'') FROM appointment_transfer_reports l JOIN payment_reports r ON r.id=l.report_id WHERE r.id=?`, id).Scan(&appointment, &patient, &visit); err != nil {
				return err
			}
			return appointmentReportIdentity(r.Context(), tx, appointment, patient, visit)
		})
		r = r.WithContext(ctx)
	}
	s.command(w, r, "transfer."+action, id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		var patient, visit, status, reference, channelID string
		var amount int64
		err := tx.QueryRowContext(ctx, "SELECT patient_id,COALESCE(visit_id,''),status,reference,channel_id,amount_minor FROM payment_reports WHERE id=?", id).Scan(&patient, &visit, &status, &reference, &channelID, &amount)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		if status != "pending" {
			return nil, core.E("conflict", 409)
		}
		a := core.ActorFrom(ctx)
		out := map[string]any{"id": id}
		if action == "reject" {
			if !required(in.Reason) {
				return nil, core.E("reason_required", 400)
			}
			status = "rejected"
		} else {
			var n int
			if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM payment_reports WHERE channel_id=? AND reference=? AND status='verified'", channelID, reference).Scan(&n); err != nil {
				return nil, err
			}
			if n != 0 {
				return nil, core.E("duplicate_transfer_reference", 409)
			}
			status = "verified"
			payment := core.ID()
			if _, err = tx.ExecContext(ctx, "INSERT INTO payments(id,patient_id,visit_id,report_id,method,amount_minor,reference,actor_id,created_at) VALUES(?,?,?,?,'transfer',?,?,?,?)", payment, patient, nullable(visit), id, amount, reference, a.ID, s.stamp()); err != nil {
				return nil, err
			}
			out["paymentId"] = payment
			if err = s.applyVerifiedAppointmentReportTx(ctx, tx, id, payment, amount); err != nil {
				return nil, err
			}
			if err = s.autoAllocateVisit(ctx, tx, payment, visit); err != nil {
				return nil, err
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE payment_reports SET status=?,reason=?,verified_by=?,verified_at=? WHERE id=?", status, in.Reason, a.ID, s.stamp(), id); err != nil {
			return nil, err
		}
		if linked != 0 {
			var appointment string
			if err = tx.QueryRowContext(ctx, `SELECT appointment_id FROM appointment_transfer_reports WHERE report_id=?`, id).Scan(&appointment); err != nil {
				return nil, err
			}
			if err = s.advanceEventTx(ctx, tx, appointment); err != nil {
				return nil, err
			}
		}
		if visit != "" && linked == 0 {
			if err = s.visitFinanceEventTx(ctx, tx, visit); err != nil {
				return nil, err
			}
		}
		out["status"] = status
		return out, nil
	})
}
func refundCapacity(ctx context.Context, q queryer, payment, exclude string, includeRequested bool) (int64, error) {
	var paid, reserved int64
	if err := q.QueryRowContext(ctx, "SELECT amount_minor FROM payments WHERE id=?", payment).Scan(&paid); errors.Is(err, sql.ErrNoRows) {
		return 0, core.E("not_found", 404)
	} else if err != nil {
		return 0, err
	}
	statuses := "'approved','executed'"
	if includeRequested {
		statuses += " ,'requested'"
	}
	err := q.QueryRowContext(ctx, "SELECT COALESCE(SUM(amount_minor),0) FROM refunds WHERE payment_id=? AND id<>? AND status IN ("+statuses+")", payment, exclude).Scan(&reserved)
	return paid - reserved, err
}
func (s *Service) refund(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PaymentID   string `json:"paymentId"`
		AmountMinor int64  `json:"amountMinor"`
		Reason      string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "refund.request", in.PaymentID, in, func(tx *sql.Tx) (any, error) {
		if !money(in.AmountMinor) || !required(in.Reason) {
			return nil, core.E("invalid_input", 400)
		}
		if a := core.ActorFrom(r.Context()); a.Portal == "guardian" {
			var patient string
			err := tx.QueryRowContext(r.Context(), "SELECT patient_id FROM payments WHERE id=?", in.PaymentID).Scan(&patient)
			if errors.Is(err, sql.ErrNoRows) {
				return nil, core.E("not_found", 404)
			}
			if err != nil {
				return nil, err
			}
			if err = binding(r.Context(), tx, a, patient); err != nil {
				return nil, err
			}
		}
		remaining, err := refundCapacity(r.Context(), tx, in.PaymentID, "", true)
		if err != nil {
			return nil, err
		}
		if remaining < in.AmountMinor {
			return nil, core.E("refund_exceeds_payment", 409)
		}
		id := core.ID()
		_, err = tx.ExecContext(r.Context(), "INSERT INTO refunds(id,payment_id,amount_minor,reason,requested_by,created_at) VALUES(?,?,?,?,?,?)", id, in.PaymentID, in.AmountMinor, in.Reason, core.ActorFrom(r.Context()).ID, s.stamp())
		return map[string]any{"id": id}, err
	})
}
func (s *Service) guardianRefunds(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	payment := r.URL.Query().Get("paymentId")
	where, args := "p.patient_id IN (SELECT patient_id FROM bindings WHERE guardian_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')", []any{a.ID}
	if patient := r.URL.Query().Get("patientId"); patient != "" {
		if err := binding(r.Context(), s.E.DB, a, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
		where += " AND p.patient_id=?"
		args = append(args, patient)
	}
	if payment != "" {
		var patient string
		err := s.E.DB.QueryRowContext(r.Context(), "SELECT patient_id FROM payments WHERE id=?", payment).Scan(&patient)
		if errors.Is(err, sql.ErrNoRows) {
			core.Fail(w, r, core.E("not_found", 404))
			return
		}
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if err = binding(r.Context(), s.E.DB, a, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
		where += " AND r.payment_id=?"
		args = append(args, payment)
	}
	out, err := pageRows(w, r, s.E.DB, "SELECT r.* FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE "+where+" ORDER BY r.created_at DESC,r.id DESC", args...)
	for _, x := range out {
		if x["requestedBy"] != a.ID {
			delete(x, "reason")
		}
		delete(x, "requestedBy")
		delete(x, "approvedBy")
		delete(x, "executedBy")
	}
	core.Handle(w, r, out, err)
}

func (s *Service) changeRefund(w http.ResponseWriter, r *http.Request, action string) {
	var in struct {
		Version   int64  `json:"version"`
		Reason    string `json:"reason"`
		Reference string `json:"reference"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "refund."+action, id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "refunds", id, in.Version); err != nil {
			return nil, err
		}
		var status, payment, requester string
		var amount int64
		if err := tx.QueryRowContext(ctx, "SELECT status,payment_id,amount_minor,requested_by FROM refunds WHERE id=?", id).Scan(&status, &payment, &amount, &requester); err != nil {
			return nil, err
		}
		a := core.ActorFrom(ctx)
		switch action {
		case "approve":
			if status != "requested" {
				return nil, core.E("conflict", 409)
			}
			remaining, err := refundCapacity(ctx, tx, payment, id, false)
			if err != nil {
				return nil, err
			}
			if remaining < amount {
				return nil, core.E("refund_exceeds_payment", 409)
			}
			var policyRaw string
			err = tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='refundPolicy'").Scan(&policyRaw)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
			var policy struct {
				RequireSeparateApprover bool `json:"requireSeparateApprover"`
			}
			if policyRaw != "" {
				if err = json.Unmarshal([]byte(policyRaw), &policy); err != nil {
					return nil, core.E("refund_policy_invalid", 409)
				}
			}
			if policy.RequireSeparateApprover && requester == a.ID {
				return nil, core.E("separate_approver_required", 403)
			}
			status = "approved"
			if _, err = tx.ExecContext(ctx, "UPDATE refunds SET status=?,approved_by=?,approved_at=?,version=version+1 WHERE id=?", status, a.ID, s.stamp(), id); err != nil {
				return nil, err
			}
		case "reject":
			if (status != "requested" && status != "approved") || !required(in.Reason) {
				return nil, core.E("conflict", 409)
			}
			status = "rejected"
			if _, err := tx.ExecContext(ctx, "UPDATE refunds SET status=?,reason=reason||?,approved_by=?,approved_at=?,version=version+1 WHERE id=?", status, "\nRejected: "+in.Reason, a.ID, s.stamp(), id); err != nil {
				return nil, err
			}
		case "execute":
			if status != "approved" || !required(in.Reference) {
				return nil, core.E("approved_refund_reference_required", 409)
			}
			remaining, err := refundCapacity(ctx, tx, payment, id, false)
			if err != nil {
				return nil, err
			}
			if remaining < amount {
				return nil, core.E("refund_exceeds_payment", 409)
			}
			var method string
			if err = tx.QueryRowContext(ctx, "SELECT method FROM payments WHERE id=?", payment).Scan(&method); err != nil {
				return nil, err
			}
			if method == "cash" {
				var n int
				if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM register_sessions WHERE closed_at IS NULL").Scan(&n); err != nil {
					return nil, err
				}
				if n != 1 {
					return nil, core.E("register_closed", 409)
				}
			}
			status = "executed"
			var reason string
			if err = tx.QueryRowContext(ctx, "SELECT reason FROM refunds WHERE id=?", id).Scan(&reason); err != nil {
				return nil, err
			}
			var visit sql.NullString
			if err = tx.QueryRowContext(ctx, "SELECT visit_id FROM refunds WHERE id=?", id).Scan(&visit); err != nil {
				return nil, err
			}
			if visit.Valid {
				if err = s.releaseVisitRefundAllocations(ctx, tx, payment, visit.String, id, amount, reason); err != nil {
					return nil, err
				}
			}
			if err = s.releaseRefundAdvancesTx(ctx, tx, payment, amount, "Refund "+id+": "+reason); err != nil {
				return nil, err
			}
			if err = s.releaseRefundAllocations(ctx, tx, payment, id, amount, reason); err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, "UPDATE refunds SET status=?,executed_by=?,executed_at=?,reference=?,version=version+1 WHERE id=?", status, a.ID, s.stamp(), in.Reference, id); err != nil {
				return nil, err
			}
		}
		return map[string]any{"id": id, "status": status}, nil
	})
}
func (s *Service) openRegister(w http.ResponseWriter, r *http.Request) {
	var in struct {
		OpeningMinor int64 `json:"openingMinor"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "register.open", "register", in, func(tx *sql.Tx) (any, error) {
		if in.OpeningMinor < 0 || in.OpeningMinor > 1000000000000 {
			return nil, core.E("invalid_input", 400)
		}
		var n int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM register_sessions WHERE closed_at IS NULL").Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("register_already_open", 409)
		}
		id := core.ID()
		_, err := tx.ExecContext(r.Context(), "INSERT INTO register_sessions(id,opened_by,opening_minor,opened_at) VALUES(?,?,?,?)", id, core.ActorFrom(r.Context()).ID, in.OpeningMinor, s.stamp())
		return map[string]any{"id": id}, err
	})
}
func (s *Service) closeRegister(w http.ResponseWriter, r *http.Request) {
	var in struct {
		CountedMinor int64  `json:"countedMinor"`
		Reason       string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "register.close", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if in.CountedMinor < 0 || in.CountedMinor > 1000000000000 {
			return nil, core.E("invalid_input", 400)
		}
		var opening, receipts, refunds int64
		var opened string
		var closed sql.NullString
		err := tx.QueryRowContext(ctx, "SELECT opening_minor,opened_at,closed_at FROM register_sessions WHERE id=?", id).Scan(&opening, &opened, &closed)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		if closed.Valid {
			return nil, core.E("conflict", 409)
		}
		if err = tx.QueryRowContext(ctx, "SELECT COALESCE(SUM(amount_minor),0) FROM payments WHERE method='cash' AND created_at>=?", opened).Scan(&receipts); err != nil {
			return nil, err
		}
		if err = tx.QueryRowContext(ctx, "SELECT COALESCE(SUM(r.amount_minor),0) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.method='cash' AND r.status='executed' AND r.executed_at>=?", opened).Scan(&refunds); err != nil {
			return nil, err
		}
		expected := opening + receipts - refunds
		discrepancy := in.CountedMinor - expected
		if discrepancy != 0 && !required(in.Reason) {
			return nil, core.E("discrepancy_reason_required", 400)
		}
		_, err = tx.ExecContext(ctx, "UPDATE register_sessions SET closed_by=?,closed_at=?,counted_minor=?,reason=? WHERE id=?", core.ActorFrom(ctx).ID, s.stamp(), in.CountedMinor, in.Reason, id)
		return map[string]any{"id": id, "expectedMinor": expected, "countedMinor": in.CountedMinor, "discrepancyMinor": discrepancy}, err
	})
}
