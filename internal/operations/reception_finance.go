package operations

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
)

type ReceptionReadiness struct {
	PreparationStatus  string                        `json:"preparationStatus"`
	PaymentStatus      string                        `json:"paymentStatus"`
	Settled            *bool                         `json:"settled,omitempty"`
	Reason             string                        `json:"reason,omitempty"`
	HasPendingTransfer bool                          `json:"hasPendingTransfer"`
	Payment            *clinic.VisitPaymentReadiness `json:"payment,omitempty"`
}

func (s *Service) receptionFinanceTx(ctx context.Context, tx *sql.Tx, a core.Actor, row *ReceptionRow) error {
	c := clinic.New(s.e)
	if row.VisitID == "" {
		funding, err := c.AppointmentFundingTx(ctx, tx, row.AppointmentID, receptionFinancialRead(a))
		if err != nil {
			return err
		}
		row.AppointmentFunding = &funding
		return nil
	}
	preparation, err := s.preparationStatus(ctx, tx, row.VisitID)
	if err != nil {
		return err
	}
	payment, paymentErr := c.VisitPaymentReadinessTx(ctx, tx, row.VisitID)
	pending, err := c.PendingVisitTransferTx(ctx, tx, row.VisitID)
	if err != nil {
		return err
	}
	if paymentErr != nil {
		var domain *core.Error
		if errors.As(paymentErr, &domain) && domain.Code == "consultation_charge_missing" {
			row.Readiness = &ReceptionReadiness{PreparationStatus: preparation, PaymentStatus: "unavailable", HasPendingTransfer: pending, Reason: domain.Code}
			return nil
		}
		return paymentErr
	}
	readiness := &ReceptionReadiness{PreparationStatus: preparation, PaymentStatus: "outstanding", Settled: &payment.Settled, HasPendingTransfer: pending}
	if payment.Settled {
		readiness.PaymentStatus = "settled"
	}
	if receptionFinancialRead(a) {
		readiness.Payment = &payment
	}
	row.Readiness = readiness
	return nil
}
func receptionPaymentMatches(row ReceptionRow, filter string) bool {
	if filter == "" || filter == "all" {
		return true
	}
	var settled, pending bool
	if row.Readiness != nil {
		if row.Readiness.PaymentStatus == "unavailable" {
			return filter == "transfer_pending" && row.Readiness.HasPendingTransfer
		}
		settled = row.Readiness.Settled != nil && *row.Readiness.Settled
		pending = row.Readiness.HasPendingTransfer
	} else if row.AppointmentFunding != nil {
		settled = row.AppointmentFunding.Status == "covered" || row.AppointmentFunding.Status == "no_fee"
		pending = row.AppointmentFunding.HasPendingTransfer
	} else {
		return false
	}
	switch filter {
	case "settled":
		return settled
	case "outstanding":
		return !settled
	case "transfer_pending":
		return pending
	}
	return false
}
