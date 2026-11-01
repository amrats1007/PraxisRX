package operations

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestDisabledTransferCannotBeSelectedForNewRegistration(t *testing.T) {
	for _, path := range []string{"appointments", "visits"} {
		for _, subtype := range []string{"instapay", "wallet"} {
			t.Run(path+"/"+subtype, func(t *testing.T) {
				h := setup(t)
				setManagedPaymentCatalog(t, h, `{"methods":[{"id":"transfer","nameAr":"تحويل","nameEn":"Transfer","enabled":false,"children":[{"id":"instapay","nameAr":"إنستاباي","nameEn":"InstaPay","enabled":true},{"id":"wallet","nameAr":"محفظة إلكترونية","nameEn":"Electronic wallet","enabled":true}]}]}`)
				body := map[string]any{"patientId": "p", "visitType": "consult", "priority": "normal", "paymentMode": "transfer", "transferType": subtype}
				if path == "appointments" {
					body["day"], body["source"] = "2026-10-06", "staff"
				}
				h.post(path, core.JSON(body), "retired", 400)
				for _, table := range []string{"appointments", "visits", "appointment_payment_choices", "payments", "commands"} {
					var count int
					if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
						t.Fatal("rejected transfer wrote data", table, count, err)
					}
				}
			})
		}
	}
}
