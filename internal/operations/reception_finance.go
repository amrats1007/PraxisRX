package operations

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
)

type ReceptionReadiness struct {
	PreparationStatus string `json:"preparationStatus"`
	CanEnterRoom      bool   `json:"canEnterRoom"`
	PaymentStatus     string `json:"paymentStatus"`
	// Retained for historical clients; new operational projections omit these fields.
	Settled            *bool                         `json:"settled,omitempty"`
	Reason             string                        `json:"reason,omitempty"`
	HasPendingTransfer bool                          `json:"hasPendingTransfer,omitempty"`
	Payment            *clinic.VisitPaymentReadiness `json:"payment,omitempty"`
}

func (s *Service) receptionFinanceTx(ctx context.Context, tx *sql.Tx, _ core.Actor, row *ReceptionRow) error {
	if row.VisitID == "" {
		return nil
	}
	preparation, canEnterRoom, err := s.preparationReadiness(ctx, tx, row.VisitID)
	if err != nil {
		return err
	}
	status := "unpaid"
	if row.PaymentMode == "cash" || row.PaymentMode == "transfer" {
		status = "paid"
	}
	row.Readiness = &ReceptionReadiness{PreparationStatus: preparation, CanEnterRoom: canEnterRoom, PaymentStatus: status}
	return nil
}

func receptionPaymentMatches(row ReceptionRow, filter string) bool {
	paid := row.PaymentMode == "cash" || row.PaymentMode == "transfer"
	switch filter {
	case "", "all":
		return true
	case "paid", "settled":
		return paid
	case "unpaid", "outstanding":
		return !paid
	}
	return false
}
