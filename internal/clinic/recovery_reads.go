package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
)

const paymentProofRead = "payments.record|payments.verify|refunds.request|refunds.approve|refunds.execute"

// Proof readers intersect the claimed and stored permission in the same read snapshot.
func (s *Service) proofSnapshot(ctx context.Context, permissions string) (*sql.Tx, error) {
	tx, err := s.E.DB.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	a := core.ActorFrom(ctx)
	current := core.Actor{ID: a.ID}
	var raw string
	var active, restricted int
	err = tx.QueryRowContext(ctx, `SELECT portal,permissions,active,must_change FROM users WHERE id=?`, a.ID).Scan(&current.Portal, &raw, &active, &restricted)
	if err == nil && (a.Portal != "staff" || current.Portal != "staff" || active != 1 || restricted != 0 || a.Restricted || json.Unmarshal([]byte(raw), &current.Permissions) != nil) {
		err = core.E("forbidden", 403)
	}
	permitted := false
	for _, p := range strings.Split(core.ReadPermissionEntry(permissions), "|") {
		if a.Can(p) && current.Can(p) {
			permitted = true
		}
	}
	if err == nil && !permitted {
		err = core.E("forbidden", 403)
	}
	if err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}
func (s *Service) advanceProof(w http.ResponseWriter, r *http.Request) {
	tx, err := s.proofSnapshot(r.Context(), paymentProofRead)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	patient := r.URL.Query().Get("patientId")
	if patient == "" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	appointment := r.PathValue("id")
	var actual string
	err = tx.QueryRowContext(r.Context(), `SELECT patient_id FROM appointments WHERE id=?`, appointment).Scan(&actual)
	if err == sql.ErrNoRows || err == nil && actual != patient {
		err = core.E("not_found", 404)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	where, args := "ad.appointment_id=? AND a.patient_id=?", []any{appointment, patient}
	if payment := r.URL.Query().Get("paymentId"); payment != "" {
		where += " AND ad.payment_id=?"
		args = append(args, payment)
	}
	if id := r.URL.Query().Get("id"); id != "" {
		where += " AND ad.id=?"
		args = append(args, id)
	}
	out, err := pageRows(w, r, tx, `SELECT ad.id,ad.appointment_id,ad.payment_id,ad.amount_minor,ad.state,ad.version,ad.created_at,ad.updated_at,ad.reason,a.patient_id,a.status AS appointment_status,a.version AS appointment_version,p.patient_id AS payment_patient_id,COALESCE(p.visit_id,'') AS payment_visit_id,COALESCE((SELECT id FROM visits WHERE appointment_id=a.id),'') AS visit_id FROM appointment_advances ad JOIN appointments a ON a.id=ad.appointment_id JOIN payments p ON p.id=ad.payment_id WHERE `+where+` ORDER BY ad.created_at DESC,ad.id DESC`, args...)
	if err == nil {
		for _, row := range out {
			if err = advanceIdentity(r.Context(), tx, appointment, row["paymentId"].(string)); err != nil {
				break
			}
		}
	}
	core.Handle(w, r, out, err)
}
func (s *Service) registerProof(w http.ResponseWriter, r *http.Request) {
	tx, err := s.proofSnapshot(r.Context(), "payments.record|refunds.execute")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	// Legacy register sessions have no version column. Immutable ID and open/close audit are the real contract.
	out, err := one(r.Context(), tx, `SELECT id,opened_by,opening_minor,opened_at,closed_by,closed_at,counted_minor,reason FROM register_sessions WHERE id=?`, r.PathValue("id"))
	core.Handle(w, r, out, err)
}
func (s *Service) bookingReportProof(w http.ResponseWriter, r *http.Request) {
	tx, err := s.proofSnapshot(r.Context(), "payments.record|payments.verify")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	appointment, patient := r.URL.Query().Get("appointmentId"), r.URL.Query().Get("patientId")
	if patient == "" {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	var actual string
	err = tx.QueryRowContext(r.Context(), `SELECT patient_id FROM appointments WHERE id=?`, appointment).Scan(&actual)
	if err == sql.ErrNoRows || err == nil && actual != patient {
		err = core.E("not_found", 404)
	}
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := pageRows(w, r, tx, `SELECT p.*,l.appointment_id FROM payment_reports p JOIN appointment_transfer_reports l ON l.report_id=p.id WHERE l.appointment_id=? AND p.patient_id=? ORDER BY p.created_at DESC,p.id DESC`, appointment, patient)
	core.Handle(w, r, out, err)
}
