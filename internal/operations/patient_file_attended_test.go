package operations

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPatientFileGuardiansReaderSeesOnlyOriginalActuallyAttendedVisitMetadata(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,chief_complaint,created_at) VALUES('attended','p','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'{}','Private complaint','2026-10-06T08:00:00Z'),('future-visit','p','consult','normal','2030-01-14T08:00:00Z','2030-01-14T08:00:00Z',2,'{}','Future','2026-10-06T08:00:00Z'),('another-child','q','consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',3,'{}','Other','2026-10-06T08:00:00Z')`, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('future-ap','p','2026-10-07T08:00:00Z','2026-10-07T08:20:00Z','consult','normal','staff',1000,'s','2026-10-06T08:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	m := http.NewServeMux()
	New(h.e).Register(m, func(permission string, fn http.HandlerFunc) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a := core.ActorFrom(r.Context())
			allowed := false
			for _, p := range strings.Split(permission, "|") {
				allowed = allowed || a.Can(p)
			}
			if !allowed {
				core.Fail(w, r, core.E("forbidden", 403))
				return
			}
			fn(w, r)
		})
	})
	get := func(path string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/api/v1/staff/"+path, nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"guardians.manage"}}))
		w := httptest.NewRecorder()
		m.ServeHTTP(w, r)
		return w
	}
	w := get("patients/p/attended-visits?limit=25")
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var out struct {
		Data []map[string]any `json:"data"`
	}
	json.Unmarshal(w.Body.Bytes(), &out)
	if len(out.Data) != 1 || out.Data[0]["id"] != "attended" || len(out.Data[0]) != 4 || strings.Contains(w.Body.String(), "Private complaint") {
		t.Fatal("attended proof scope", w.Body.String())
	}
	w = get("patients?search=p")
	if w.Code != 403 {
		t.Fatal("registry lookup broadened", w.Code, w.Body.String())
	}
	h.db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,identity,created_at) VALUES('fresh-parent','guardian','fresh-parent','Synthetic parent','x','Verified identity','2026-10-06T08:00:00Z')`)
	linkCode := h.seedGuardianLinkCode("fresh-parent")
	h.post("bindings", `{"guardianId":"fresh-parent","patientId":"p","relationship":"parent","visitId":"future-ap","inPerson":true,"evidenceNote":"Actual proof required","linkCode":"`+linkCode+`"}`, "future-proof", 400)
	h.post("bindings", `{"guardianId":"fresh-parent","patientId":"p","relationship":"parent","visitId":"attended","inPerson":true,"evidenceNote":"Identity inspected in person","linkCode":"`+linkCode+`"}`, "real-proof", 200)
}
