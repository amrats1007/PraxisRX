package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRegistrationSourceAndNotesAreAtomicWithCreateOnlyArrival(t *testing.T) {
	h := setup(t)
	grants := `["visits.create","patients.read"]`
	h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, grants)
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"visits.create", "patients.read"}}
	body := `{"patientId":"p","visitType":"consult","priority":"normal","source":"custom-referral","notes":"Initial organizational note"}`
	call := func() *httptest.ResponseRecorder {
		request := httptest.NewRequest("POST", "/api/v1/staff/visits", strings.NewReader(body))
		request.Header.Set("Idempotency-Key", "source-atomic")
		request = request.WithContext(core.WithActor(request.Context(), actor))
		response := httptest.NewRecorder()
		h.mux.ServeHTTP(response, request)
		return response
	}
	first := call()
	if first.Code != 200 {
		t.Fatal(first.Code, first.Body.String())
	}
	var source, notes string
	if err := h.db.QueryRow(`SELECT source,notes FROM visit_registration`).Scan(&source, &notes); err != nil || source != "custom-referral" || notes != "Initial organizational note" {
		t.Fatal(source, notes, err)
	}
	second := call()
	if second.Code != 200 || second.Body.String() != first.Body.String() {
		t.Fatal("replay changed", second.Code, second.Body.String())
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&count)
	if count != 1 {
		t.Fatal(count)
	}
}
