package clinic

import (
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestStaffOrderListIncludesOriginalVisitDateWithoutVisitReadPermission(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "order-with-visit")
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-10-02T09:00:00Z' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "/api/v1/staff/test-orders?patientId=p", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"results.capture"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	_, out := h.call("staff", "GET", "test-orders?patientId=p", "", "")
	rows := out["data"].([]any)
	if len(rows) != 1 {
		t.Fatal(out)
	}
	order := rows[0].(map[string]any)
	if order["id"] != id || order["visitDate"] != "2026-10-02T09:00:00Z" || order["patientId"] != "p" || order["visitId"] != "v" {
		t.Fatal("order date must come from its original visit", order)
	}
}
