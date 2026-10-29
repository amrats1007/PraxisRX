package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// These helpers represent retained historical privacy state, independent of the
// removed visibility API. Versions follow the former mutation's stored shape.
func seedLegacyPrivateRecord(t *testing.T, a *App, id, reason string) {
	t.Helper()
	execFixture(t, a, `UPDATE records SET restricted=1,restriction_reason=?,version=version+1 WHERE id=?`, reason, id)
}

func seedLegacyOrderVisibility(t *testing.T, a *App, id string, restricted bool) {
	t.Helper()
	execFixture(t, a, `UPDATE test_orders SET restricted=?,version=version+1 WHERE id=?`, restricted, id)
	execFixture(t, a, `UPDATE records SET restricted=?,version=version+1 WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=?`, restricted, id)
}

func seedLegacyVisibilityEvent(t *testing.T, a *App, action, resource string) int64 {
	t.Helper()
	execFixture(t, a, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,'doctor',?,?,?)`, core.ID(), action, resource, core.Now())
	var seq int64
	if err := a.Engine.DB.QueryRow(`SELECT MAX(seq) FROM outbox`).Scan(&seq); err != nil {
		t.Fatal(err)
	}
	return seq
}

func TestRetiredVisibilityRoutesCannotUnrestrictHistoricalFiles(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/result", "result", `{"version":1,"result":{"text":"private"}}`), 200)
	var record string
	if err := a.Engine.DB.QueryRow(`SELECT id FROM records WHERE kind='test_result'`).Scan(&record); err != nil {
		t.Fatal(err)
	}
	seedLegacyOrderVisibility(t, a, "order", true)
	for _, path := range []string{"/api/v1/staff/records/" + record + "/restrict", "/api/v1/staff/test-orders/order/restrict"} {
		w := fileJSON(t, a, doctor, "POST", path, core.ID(), `{"version":3,"restricted":false,"reason":"Attempt to restore visibility"}`)
		if w.Code != 404 && w.Code != 405 {
			t.Fatal("retired route available", path, w.Code, w.Body.String())
		}
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records/"+record, "", ""), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/test-orders/order", "", ""), 404)
}
