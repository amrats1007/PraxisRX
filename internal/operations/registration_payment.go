package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/misktech/praxisrx/internal/config"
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
	var previousMode, previousSub string
	err := tx.QueryRowContext(ctx, `SELECT payment_mode,transfer_type FROM appointment_payment_choices WHERE appointment_id=?`, appointment).Scan(&previousMode, &previousSub)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	// An exact retained choice is historical metadata, including its original
	// labels. Catalog removal, disabling or renaming must not block other edits.
	if err == nil && previousMode == *mode && previousSub == transferType {
		return nil
	}
	catalog := config.DefaultPaymentMethods()
	var raw string
	err = tx.QueryRowContext(ctx, `SELECT value FROM settings WHERE key='paymentMethods'`).Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil {
		catalog, err = config.ParsePaymentMethods(json.RawMessage(raw))
		if err != nil {
			return err
		}
	}
	ar, en, ok := catalog.Resolve(*mode, transferType, true)
	if !ok {
		return core.E("invalid_input", 400)
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type,payment_label_ar,payment_label_en) VALUES(?,?,?,?,?)
 ON CONFLICT(appointment_id) DO UPDATE SET payment_mode=excluded.payment_mode,transfer_type=excluded.transfer_type,payment_label_ar=excluded.payment_label_ar,payment_label_en=excluded.payment_label_en`, appointment, *mode, transferType, ar, en)
	return err
}

const appointmentPaymentFields = `,COALESCE((SELECT payment_mode FROM appointment_payment_choices WHERE appointment_id=a.id),'') AS payment_mode,COALESCE((SELECT transfer_type FROM appointment_payment_choices WHERE appointment_id=a.id),'') AS transfer_type,COALESCE((SELECT payment_label_ar FROM appointment_payment_choices WHERE appointment_id=a.id),'') AS payment_label_ar,COALESCE((SELECT payment_label_en FROM appointment_payment_choices WHERE appointment_id=a.id),'') AS payment_label_en`
const visitPaymentFields = `,COALESCE((SELECT payment_mode FROM appointment_payment_choices WHERE appointment_id=v.appointment_id),'') AS payment_mode,COALESCE((SELECT transfer_type FROM appointment_payment_choices WHERE appointment_id=v.appointment_id),'') AS transfer_type,COALESCE((SELECT payment_label_ar FROM appointment_payment_choices WHERE appointment_id=v.appointment_id),'') AS payment_label_ar,COALESCE((SELECT payment_label_en FROM appointment_payment_choices WHERE appointment_id=v.appointment_id),'') AS payment_label_en`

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
		var appointment string
		if err := tx.QueryRowContext(ctx, "SELECT appointment_id FROM visits WHERE id=?", id).Scan(&appointment); err != nil {
			return nil, err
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
