package app

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianSeesPendingTestsOnlyWhenRequestedByAVisiblePrescription(t *testing.T) {
	a, _, guardian := fileFixture(t)
	stamp := core.Now()
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('rx-visit','child','consult','normal','now','now',1,'[]','now')`)
	execFixture(t, a, `INSERT INTO test_orders(id,patient_id,visit_id,name,category,created_at) VALUES('picked','child','rx-visit','CBC-sentinel','lab',?),('skipped','child','rx-visit','ESR-sentinel','lab',?),('hidden','child','rx-visit','Hidden-sentinel','lab',?)`, stamp, stamp, stamp)
	execFixture(t, a, `UPDATE test_orders SET restricted=1 WHERE id='hidden'`)
	path := "/api/v1/guardian/test-orders?patientId=child&visitId=rx-visit"
	list := func(query string) string {
		res := fileJSON(t, a, guardian, "GET", path+query, "", "")
		fileStatus(t, res, 200)
		return res.Body.String()
	}
	if body := list("&requested=1"); strings.Contains(body, "CBC-sentinel") {
		t.Fatal("pending test shown without a prescription requesting it")
	}
	execFixture(t, a, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx','child','rx-visit','prescription','{"medicines":[{"name":"Drug","amount":1,"unit":"ml","schedule":"daily"}],"selectedTestOrderIds":["picked","hidden"]}','saved','doctor',?)`, stamp)
	body := list("&requested=1")
	if !strings.Contains(body, "CBC-sentinel") {
		t.Fatal("guardian cannot see a test requested by the visit prescription")
	}
	if strings.Contains(body, "ESR-sentinel") || strings.Contains(body, "Hidden-sentinel") {
		t.Fatal("guardian sees an unselected or restricted pending test")
	}
	if strings.Contains(list(""), "CBC-sentinel") {
		t.Fatal("results listing now includes pending tests")
	}
	execFixture(t, a, `UPDATE records SET restricted=1 WHERE id='rx'`)
	if strings.Contains(list("&requested=1"), "CBC-sentinel") {
		t.Fatal("restricted prescription still exposes its requested tests")
	}
}
