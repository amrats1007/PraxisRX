package app

import (
	"net/http"

	"github.com/misktech/praxisrx/internal/core"
)

func (a *App) registerDataAccess() {
	a.mux.Handle("GET /api/v1/staff/data-access", a.Auth.Middleware("", a.readDataAccess))
	a.mux.Handle("POST /api/v1/staff/data-access", a.Auth.Middleware("", a.writeDataAccess))
}

func (a *App) readDataAccess(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	resource := core.DataResource{ApplicationID: q.Get("applicationId"), Type: q.Get("resourceType"), ID: q.Get("resourceId"), Key: q.Get("itemKey")}
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	state, err := core.ReadDataLock(r.Context(), a.Engine.DB, actor, resource)
	core.Handle(w, r, state, err)
}

func (a *App) writeDataAccess(w http.ResponseWriter, r *http.Request) {
	var input struct {
		core.DataResource
		Version int64 `json:"version"`
		Closed  *bool `json:"closed"`
	}
	if err := core.Decode(r, &input); err != nil {
		core.Fail(w, r, err)
		return
	}
	if input.Closed == nil || input.Version < 0 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	state, err := a.Engine.SetDataLock(r.Context(), core.ActorFrom(r.Context()), core.Key(r), input.DataResource, input.Version, *input.Closed)
	core.Handle(w, r, state, err)
}
