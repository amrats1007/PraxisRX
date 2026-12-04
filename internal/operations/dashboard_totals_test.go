package operations

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestDashboardTotalsDoNotRunCorrelatedLedgerQueries(t *testing.T) {
	h := setup(t)
	for _, q := range []string{dashboardOutstandingSQL, core.ChargeOutstandingSQL, core.UnallocatedCreditSQL} {
		rows, err := h.db.Query("EXPLAIN QUERY PLAN " + q)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var id, parent, unused int
			var detail string
			if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
				t.Fatal(err)
			}
			if strings.Contains(detail, "CORRELATED") {
				t.Errorf("lifetime total repeats ledger lookup per row: %s", detail)
			}
		}
		if err := rows.Err(); err != nil {
			t.Error(err)
		}
		rows.Close()
	}
}

func TestDashboardTotalsKeepMergedBalancesAdjustmentsAndRefundSemantics(t *testing.T) {
	h := setup(t)
	_, err := h.db.Exec(`
 INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Alias','p','now'),('credit','Credit',NULL,'now');
 INSERT INTO charges(id,patient_id,description,amount_minor,original_id,actor_id,created_at) VALUES('c1','p','consultation',10000,NULL,'s','now'),('adjustment','alias','correction',-1000,'c1','s','now'),('c2','credit','test',3000,NULL,'s','now');
 INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('pay1','alias','cash',4000,'s','now'),('pay2','credit','cash',5000,'s','now');
 INSERT INTO refunds(id,payment_id,amount_minor,reason,status,requested_by,created_at) VALUES('r1','pay1',500,'synthetic','executed','s','now'),('r2','pay1',2000,'synthetic','requested','s','now');
 INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('a1','pay1','c1',3500,'synthetic','s','now'),('a2','pay2','c2',3000,'synthetic','s','now'),('a3','pay1','c1',-500,'synthetic reversal','s','now');
 `)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range []struct {
		q    string
		want int64
	}{{dashboardOutstandingSQL, 5500}, {core.ChargeOutstandingSQL, 6000}, {core.UnallocatedCreditSQL, 2500}} {
		var got int64
		if err := h.db.QueryRow(item.q).Scan(&got); err != nil || got != item.want {
			t.Errorf("total=%d want=%d err=%v", got, item.want, err)
		}
	}
}
