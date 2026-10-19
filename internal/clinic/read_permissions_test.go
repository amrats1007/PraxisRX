package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReadOnlyClinicalOperationsAndFinanceCannotMutate(t *testing.T) {
	h := setup(t)
	permissions := []string{"tasks.read", "stock.read", "payments.read", "refunds.read", "results.read"}
	if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(permissions)); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: permissions}
	for _, tc := range []struct {
		method, path string
		status       int
	}{
		{"GET", "tasks", 200}, {"GET", "stock", 200}, {"GET", "payments", 200}, {"GET", "refunds", 200}, {"GET", "external-results?patientId=p", 200},
		{"POST", "stock/products", 403}, {"POST", "stock/receive", 403}, {"POST", "payments/cash", 403}, {"POST", "refunds", 403}, {"POST", "external-results", 403},
	} {
		req := httptest.NewRequest(tc.method, "/api/v1/staff/"+tc.path, strings.NewReader(`{}`))
		req = req.WithContext(core.WithActor(req.Context(), actor))
		out := httptest.NewRecorder()
		h.mux.ServeHTTP(out, req)
		if out.Code != tc.status {
			t.Fatalf("%s %s =>%d %s", tc.method, tc.path, out.Code, out.Body.String())
		}
	}
}
