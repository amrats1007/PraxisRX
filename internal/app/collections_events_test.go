package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestCollectionsReadersReceiveOnlyCoarseFinanceAndVisitChanges(t *testing.T) {
	a := testApp(t)
	for _, action := range []string{"payment.cash", "refund.reception.execute", "charge.adjust", "visit.payment_choice", "appointment.update", "patient.merge"} {
		got, visible, err := a.projectEvent(t.Context(), core.Actor{ID: "report-reader", Portal: "staff", Permissions: []string{"reports.read"}}, "colleague", Event{Action: action, Resource: "private-id"})
		if err != nil || !visible || got.Action != "reports.collections.changed" || got.Resource != "collections" {
			t.Fatal(action, got, visible, err)
		}
	}
}
