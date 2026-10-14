package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

func (s *Service) financialSummary(w http.ResponseWriter, r *http.Request) {
	patient := r.URL.Query().Get("patientId")
	if !required(patient) {
		core.Fail(w, r, core.E("patient_required", 400))
		return
	}
	tx, err := s.E.DB.BeginTx(r.Context(), nil)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer tx.Rollback()
	where := "patient_id IN " + staffPatientFamily
	actor := core.ActorFrom(r.Context())
	if actor.Portal == "guardian" {
		if err = binding(r.Context(), tx, actor, patient); err != nil {
			core.Fail(w, r, err)
			return
		}
		where = "patient_id=?"
	} else {
		patient, err = staffFamilyRoot(r.Context(), tx, patient)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	query := "WITH selected AS(SELECT id FROM patients WHERE id IN(SELECT patient_id FROM charges WHERE " + where + " UNION SELECT patient_id FROM payments WHERE " + where + ")) SELECT COALESCE((SELECT SUM(amount_minor) FROM charges WHERE patient_id IN(SELECT id FROM selected)),0) AS charges_minor,COALESCE((SELECT SUM(amount_minor) FROM payments WHERE patient_id IN(SELECT id FROM selected)),0) AS receipts_minor,COALESCE((SELECT SUM(r.amount_minor) FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.status='executed' AND p.patient_id IN(SELECT id FROM selected)),0) AS refunds_minor,COALESCE((SELECT SUM(c.amount_minor+COALESCE((SELECT SUM(x.amount_minor) FROM charges x WHERE x.original_id=c.id),0)-COALESCE((SELECT SUM(x.amount_minor) FROM payment_allocations x WHERE x.charge_id=c.id),0)) FROM charges c WHERE c.original_id IS NULL AND c.patient_id IN(SELECT id FROM selected)),0) AS charge_outstanding_minor,COALESCE((SELECT SUM(p.amount_minor-COALESCE((SELECT SUM(r.amount_minor) FROM refunds r WHERE r.payment_id=p.id AND r.status='executed'),0)-COALESCE((SELECT SUM(x.amount_minor) FROM payment_allocations x WHERE x.payment_id=p.id),0)) FROM payments p WHERE p.patient_id IN(SELECT id FROM selected)),0) AS unallocated_credit_minor"
	out, err := one(r.Context(), tx, query, patient, patient)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out["accountBalanceMinor"] = out["chargesMinor"].(int64) - out["receiptsMinor"].(int64) + out["refundsMinor"].(int64)
	out["asOf"] = s.stamp()
	if err = tx.Commit(); err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, out)
}
