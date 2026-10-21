package clinic

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func (s *Service) adjustCharge(w http.ResponseWriter, r *http.Request) {
	var in struct {
		AmountMinor int64  `json:"amountMinor"`
		Reason      string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "charge.adjust", id, in, func(tx *sql.Tx) (any, error) {
		return s.adjustChargeTx(r.Context(), tx, id, in.AmountMinor, in.Reason)
	})
}

// AdjustConsultationTx appends an adjustment within the caller's existing command.
func (s *Service) AdjustConsultationTx(ctx context.Context, tx *sql.Tx, visitID string, amountMinor int64, reason string) (map[string]any, error) {
	var id string
	if err := tx.QueryRowContext(ctx, `SELECT id FROM charges WHERE visit_id=? AND description='consultation' AND original_id IS NULL`, visitID).Scan(&id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("consultation_charge_missing", 409)
		}
		return nil, err
	}
	return s.adjustChargeTx(ctx, tx, id, amountMinor, reason)
}
func (s *Service) adjustChargeTx(ctx context.Context, tx *sql.Tx, id string, amountMinor int64, reason string) (map[string]any, error) {
	if amountMinor == 0 || amountMinor < -1000000000000 || amountMinor > 1000000000000 || !required(reason) {
		return nil, core.E("invalid_input", 400)
	}
	var patient, visit, appointment, description string
	var original sql.NullString
	var amount, total int64
	err := tx.QueryRowContext(ctx, "SELECT patient_id,COALESCE(visit_id,''),COALESCE(appointment_id,''),description,original_id,amount_minor FROM charges WHERE id=?", id).Scan(&patient, &visit, &appointment, &description, &original, &amount)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, core.E("not_found", 404)
	}
	if err != nil {
		return nil, err
	}
	if original.Valid || amount < 0 {
		return nil, core.E("adjust_original_charge", 409)
	}
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(SUM(amount_minor),0) FROM charges WHERE id=? OR original_id=?", id, id).Scan(&total); err != nil {
		return nil, err
	}
	if total+amountMinor < 0 || total+amountMinor > 1000000000000 {
		return nil, core.E("charge_adjustment_exceeds_balance", 409)
	}
	adjustment := core.ID()
	if _, err = tx.ExecContext(ctx, "INSERT INTO charges(id,patient_id,visit_id,appointment_id,description,amount_minor,original_id,reason,actor_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", adjustment, patient, nullable(visit), nullable(appointment), "adjustment: "+description, amountMinor, id, reason, core.ActorFrom(ctx).ID, s.stamp()); err != nil {
		return nil, err
	}
	if err = s.releaseChargeAllocations(ctx, tx, id, adjustment, reason); err != nil {
		return nil, err
	}
	if appointment != "" {
		if err = s.advanceEventTx(ctx, tx, appointment); err != nil {
			return nil, err
		}
	}
	return one(ctx, tx, "SELECT * FROM charges WHERE id=?", adjustment)
}
