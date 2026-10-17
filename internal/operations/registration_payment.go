package operations

import (
	"context"
	"database/sql"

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
