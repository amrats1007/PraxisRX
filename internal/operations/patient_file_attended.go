package operations

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
)

// Binding verification needs exact attended-source metadata, independently of
// general registry/clinical history access. It never follows a merge alias.
func (s *Service) attendedBindingVisits(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	if a.Portal != "staff" || !core.CanAny(a, core.PermissionEntry("guardians.manage")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	id := r.PathValue("id")
	if err := existsPatient(r.Context(), s.e.DB, id); err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := pageRows(w, r, s.e.DB, `SELECT id,patient_id,arrived_at,status FROM visits WHERE patient_id=? AND status NOT IN('cancelled','no_show') AND arrived_at<>'' AND julianday(arrived_at)<=julianday(?) ORDER BY arrived_at DESC,id DESC`, id, s.now())
	core.Handle(w, r, out, err)
}
