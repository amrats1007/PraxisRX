package operations

import (
	"context"
	"database/sql"
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

// This is registration metadata, not a receipt, transfer report or settlement.
// Omission preserves a previously recorded choice when scheduling is edited.
func saveRegistrationPayment(ctx context.Context, tx *sql.Tx, appointment string, mode *string, transferType string) error {
	if mode == nil {
		if transferType != "" {
			return core.E("invalid_input", 400)
		}
		return nil
	}
	if core.ActorFrom(ctx).Portal != "staff" {
		return core.E("forbidden", 403)
	}
	if !receptionChoice(*mode, "later", "cash", "transfer") ||
		(*mode == "transfer" && !receptionChoice(transferType, "instapay", "wallet")) ||
		(*mode != "transfer" && transferType != "") {
		return core.E("invalid_input", 400)
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES(?,?,?)
 ON CONFLICT(appointment_id) DO UPDATE SET payment_mode=excluded.payment_mode,transfer_type=excluded.transfer_type`, appointment, *mode, transferType)
	return err
}

const appointmentPaymentFields = `,COALESCE((SELECT payment_mode FROM appointment_payment_choices WHERE appointment_id=a.id),'') AS payment_mode,COALESCE((SELECT transfer_type FROM appointment_payment_choices WHERE appointment_id=a.id),'') AS transfer_type`
const visitPaymentFields = `,COALESCE((SELECT payment_mode FROM appointment_payment_choices WHERE appointment_id=v.appointment_id),'') AS payment_mode,COALESCE((SELECT transfer_type FROM appointment_payment_choices WHERE appointment_id=v.appointment_id),'') AS transfer_type`

// Recording a method never creates a charge, payment, allocation or receipt.
func (s *Service) visitPaymentChoice(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version      int64   `json:"version"`
		PaymentMode  *string `json:"paymentMode"`
		TransferType string  `json:"transferType,omitempty"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.ActorFrom(r.Context())
	ctx := receptionCommandAuthority(r.Context(), a, "queue.manage|visits.manage")
	id := r.PathValue("id")
	result, err := s.e.Command(ctx, a, core.Key(r), "visit.payment_choice", id, in, func(tx *sql.Tx) (any, error) {
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		if in.PaymentMode == nil {
			return nil, core.E("invalid_input", 400)
		}
		var appointment, status string
		if err := tx.QueryRowContext(ctx, "SELECT appointment_id,status FROM visits WHERE id=?", id).Scan(&appointment, &status); err != nil {
			return nil, err
		}
		if status == "cancelled" {
			return nil, core.E("visit_not_waiting", 409)
		}
		if err := saveRegistrationPayment(ctx, tx, appointment, in.PaymentMode, in.TransferType); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE visits SET version=version+1 WHERE id=?", id); err != nil {
			return nil, err
		}
		return visitRow(ctx, tx, id)
	})
	handleOperationCommandResult(w, r, "visit.payment_choice", result, err)
}
