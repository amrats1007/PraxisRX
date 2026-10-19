package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReadOnlyReceptionGrantsNeverAuthorizeBookingOrPreferencesWrites(t *testing.T) {
	h := setup(t)
	permissions := []string{"appointments.read", "visits.read", "visits.intake.read", "guardians.read"}
	if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(permissions)); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: permissions}
	for _, tc := range []struct {
		method, path, body string
		status             int
	}{
		{"GET", "appointments?day=2026-10-06", "", 200}, {"GET", "reception/day?day=2026-10-06", "", 200}, {"GET", "reception/intake-settings", "", 200}, {"GET", "guardians?search=", "", 200},
		{"POST", "appointments", `{"patientId":"p"}`, 403}, {"POST", "visits", `{"patientId":"p"}`, 403}, {"PUT", "reception/preferences", `{}`, 403},
	} {
		req := httptest.NewRequest(tc.method, "/api/v1/staff/"+tc.path, strings.NewReader(tc.body))
		req = req.WithContext(core.WithActor(req.Context(), actor))
		out := httptest.NewRecorder()
		h.mux.ServeHTTP(out, req)
		if out.Code != tc.status {
			t.Fatalf("%s %s =>%d %s", tc.method, tc.path, out.Code, out.Body.String())
		}
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count)
	if count != 0 {
		t.Fatal("reader created appointment")
	}
}
