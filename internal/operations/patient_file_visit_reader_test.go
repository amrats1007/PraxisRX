package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPatientFileClinicalReaderHasVisitHistoryWithoutRegistryGrant(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,chief_complaint,created_at) VALUES('history','p','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'{}','Historical complaint','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	m := http.NewServeMux()
	New(h.e).Register(m, func(permission string, fn http.HandlerFunc) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a := core.ActorFrom(r.Context())
			if !a.Can(permission) && permission != "patients.read|clinical.read" {
				core.Fail(w, r, core.E("forbidden", 403))
				return
			}
			if permission == "patients.read|clinical.read" && !a.Can("patients.read") && !a.Can("clinical.read") {
				core.Fail(w, r, core.E("forbidden", 403))
				return
			}
			fn(w, r)
		})
	})
	r := httptest.NewRequest("GET", "/api/v1/staff/visits?patientId=p&limit=25", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.read"}}))
	w := httptest.NewRecorder()
	m.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	r = httptest.NewRequest("GET", "/api/v1/staff/patients?search=p", nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.read"}}))
	w = httptest.NewRecorder()
	m.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("registry scope broadened", w.Code, w.Body.String())
	}
}
