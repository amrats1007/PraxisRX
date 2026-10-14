package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"math"
	"net/http"
	"strings"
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

type vaccineOrder struct {
	ProductID         string  `json:"productId"`
	Quantity          int64   `json:"quantity"`
	DoseAmount        float64 `json:"doseAmount"`
	DoseUnit          string  `json:"doseUnit"`
	DiscrepancyReason string  `json:"discrepancyReason"`
}

func (s *Service) taskVaccineOrder(ctx context.Context, tx *sql.Tx, task, patient, visit, taskBody string, entered json.RawMessage) (vaccineOrder, json.RawMessage, error) {
	var details vaccineOrder
	if json.Unmarshal([]byte(taskBody), &details) != nil {
		return details, nil, core.E("invalid_vaccine_order", 409)
	}
	var source, sourcePatient, sourceVisit, status, sourceBody, signedBy string
	err := tx.QueryRowContext(ctx, "SELECT r.id,r.patient_id,COALESCE(r.visit_id,''),r.status,r.body,COALESCE(r.signed_by,'') FROM tasks t JOIN records r ON r.id=t.record_id WHERE t.id=?", task).Scan(&source, &sourcePatient, &sourceVisit, &status, &sourceBody, &signedBy)
	if errors.Is(err, sql.ErrNoRows) {
		return details, nil, core.E("doctor_order_required", 409)
	}
	if err != nil {
		return details, nil, err
	}
	if sourcePatient != patient || sourceVisit != visit || visit == "" || status != "signed" || signedBy == "" {
		return details, nil, core.E("signed_doctor_order_required", 409)
	}
	var doctor, exited int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE id=? AND portal='staff'", signedBy).Scan(&doctor); err != nil {
		return details, nil, err
	}
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM room_sessions WHERE visit_id=? AND exited_at IS NOT NULL", visit).Scan(&exited); err != nil {
		return details, nil, err
	}
	if doctor != 1 || exited == 0 {
		return details, nil, core.E("doctor_order_context_required", 409)
	}
	var sourceObject map[string]json.RawMessage
	if json.Unmarshal([]byte(sourceBody), &sourceObject) != nil {
		return details, nil, core.E("invalid_vaccine_order", 409)
	}
	orderBody := json.RawMessage(sourceBody)
	if taskObject, ok := sourceObject["postTask"]; ok {
		orderBody = taskObject
	}
	var order vaccineOrder
	if json.Unmarshal(orderBody, &order) != nil || !required(order.ProductID) || order.Quantity <= 0 || order.DoseAmount <= 0 || math.IsNaN(order.DoseAmount) || math.IsInf(order.DoseAmount, 0) || !required(order.DoseUnit) {
		return details, nil, core.E("doctor_order_dose_required", 409)
	}
	if details.ProductID != order.ProductID || details.Quantity != order.Quantity || details.DoseAmount != order.DoseAmount || !strings.EqualFold(strings.TrimSpace(details.DoseUnit), strings.TrimSpace(order.DoseUnit)) {
		return details, nil, core.E("task_order_mismatch", 409)
	}
	var actual struct {
		DoseAmount *float64 `json:"doseAmount"`
		DoseUnit   string   `json:"doseUnit"`
		Site       string   `json:"site"`
	}
	if json.Unmarshal(entered, &actual) != nil || actual.DoseAmount == nil || actual.DoseUnit == "" || !required(actual.Site) {
		return details, nil, core.E("administration_dose_required", 400)
	}
	if *actual.DoseAmount != order.DoseAmount || !strings.EqualFold(strings.TrimSpace(actual.DoseUnit), strings.TrimSpace(order.DoseUnit)) {
		return details, nil, core.E("administration_dose_mismatch", 409)
	}
	var result map[string]any
	if json.Unmarshal(entered, &result) != nil {
		return details, nil, core.E("invalid_input", 400)
	}
	for key, want := range map[string]any{"productId": order.ProductID, "patientId": patient, "visitId": visit, "quantity": float64(order.Quantity)} {
		if got, present := result[key]; present && got != want {
			return details, nil, core.E("administration_order_mismatch", 409)
		}
	}
	result["doctorOrderId"] = source
	result["taskId"] = task
	result["intendedDoseAmount"] = order.DoseAmount
	result["intendedDoseUnit"] = order.DoseUnit
	result["doseUnit"] = order.DoseUnit
	return details, json.RawMessage(core.JSON(result)), nil
}
