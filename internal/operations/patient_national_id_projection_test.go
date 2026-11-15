package operations

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPatientNationalIDSummaryProjectionsRespectRegistryRead(t *testing.T) {
	h := setup(t)
	allowOpenVisitBookings(t, h)
	const nationalID = "32301010112347"
	if _, err := h.db.Exec(`UPDATE patients SET national_id=? WHERE id='p'`, nationalID); err != nil {
		t.Fatal(err)
	}
	seedReceptionVisit(t, h, "national-visit", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	h.post("appointments", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":"staff"}`, "national-booking", 200)
	for _, read := range []bool{false, true} {
		permissions := []string{"queue.read", "appointments.manage", "clinical.read"}
		if read {
			permissions = append(permissions, "patients.read")
		}
		for _, path := range []string{"reception/day?attendedOnly=true", "reception/visits/national-visit/preparation", "appointments?day=2026-10-06&status=all", "appointments?day=2026-10-06", "visits?id=national-visit"} {
			r := httptest.NewRequest("GET", "/api/v1/staff/"+path, nil)
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
			w := httptest.NewRecorder()
			h.mux.ServeHTTP(w, r)
			if w.Code != 200 {
				t.Fatalf("%s read=%v status=%d body=%s", path, read, w.Code, w.Body.String())
			}
			if strings.Contains(w.Body.String(), nationalID) != read {
				t.Fatalf("%s read=%v has unexpected national ID visibility: %s", path, read, w.Body.String())
			}
		}
	}
	code, out := h.call("staff", "GET", "dashboard", "", "")
	if code != 200 || !strings.Contains(core.JSON(out), nationalID) {
		t.Fatal("dashboard omits registered national ID", code, out)
	}
}

func TestPatientNationalIDPreparationRequiresCurrentRegistryRead(t *testing.T) {
	for _, rights := range []string{"claimed only", "stored only", "both", "registry only"} {
		t.Run(rights, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE patients SET national_id='32301010112347' WHERE id='p'`); err != nil {
				t.Fatal(err)
			}
			seedReceptionVisit(t, h, "national-visit", "p", "waiting", "2026-10-06T08:00:00Z", 1)
			claimed, stored := []string{"queue.read"}, []string{"queue.read"}
			if rights != "stored only" {
				claimed = append(claimed, "patients.read")
			}
			if rights != "claimed only" {
				stored = append(stored, "patients.read")
			}
			if rights == "registry only" {
				claimed, stored = []string{"patients.read"}, []string{"patients.read"}
			}
			if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(stored)); err != nil {
				t.Fatal(err)
			}
			r := httptest.NewRequest("GET", "/api/v1/staff/reception/visits/national-visit/preparation", nil)
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: claimed}))
			w := httptest.NewRecorder()
			h.mux.ServeHTTP(w, r)
			wantStatus := 200
			if rights == "registry only" {
				wantStatus = 403
			}
			if w.Code != wantStatus || strings.Contains(w.Body.String(), "32301010112347") != (rights == "both") {
				t.Fatal(w.Code, w.Body.String())
			}
		})
	}
}

func TestPatientNationalIDDoesNotBorrowCanonicalIdentityAndGuardianStaysScoped(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE patients SET national_id='32301010112347' WHERE id='p'`)
	h.db.Exec(`UPDATE patients SET canonical_id='p',national_id='' WHERE id='q'`)
	seedReceptionVisit(t, h, "national-source", "q", "waiting", "2026-10-06T08:00:00Z", 1)
	code, out := h.call("staff", "GET", "reception/day?attendedOnly=true", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	row := out["data"].(map[string]any)["rows"].([]any)[0].(map[string]any)
	if _, exists := row["nationalId"]; exists {
		t.Fatal("borrowed canonical national ID", row)
	}
	code, out = h.call("guardian", "GET", "children", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	children := out["data"].(map[string]any)["patients"].([]any)
	if len(children) != 1 || children[0].(map[string]any)["id"] != "p" || children[0].(map[string]any)["nationalId"] != "32301010112347" {
		t.Fatal(children)
	}
}
