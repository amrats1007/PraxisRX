package auth

import (
	"net/http"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

func (s *Service) registerApplicationAccess(m *http.ServeMux) {
	entry := strings.Join(Permissions, "|")
	m.Handle("GET /api/v1/staff/application-access", s.Middleware(entry, func(w http.ResponseWriter, r *http.Request) {
		states, err := s.e.ApplicationStates(r.Context(), core.ActorFrom(r.Context()))
		a := core.ActorFrom(r.Context())
		visible := states[:0]
		for _, state := range states {
			if a.ApplicationLevels != nil && core.ApplicationLevel(a, state.ID) < 1 {
				continue
			}
			state.CanClose = false
			visible = append(visible, state)
		}
		states = visible
		core.Handle(w, r, states, err)
	}))
	m.Handle("GET /api/v1/guardian/application-access", s.Middleware("", func(w http.ResponseWriter, r *http.Request) {
		states, err := s.e.ApplicationStates(r.Context(), core.ActorFrom(r.Context()))
		core.Handle(w, r, states, err)
	}))
	for _, verb := range []string{"close", "open"} {
		closed := verb == "close"
		m.Handle("POST /api/v1/staff/application-access/{id}/"+verb, s.Middleware(entry, func(w http.ResponseWriter, r *http.Request) {
			if closed {
				if _, ok := core.ApplicationByID(r.PathValue("id")); !ok {
					core.Fail(w, r, core.E("not_found", 404))
					return
				}
				core.Fail(w, r, core.E("application_close_retired", 410))
				return
			}
			var body struct {
				Version int64 `json:"version"`
			}
			if err := core.Decode(r, &body); err != nil {
				core.Fail(w, r, err)
				return
			}
			if body.Version < 0 {
				core.Fail(w, r, core.E("invalid_input", 400))
				return
			}
			state, err := s.e.SetApplicationClosed(r.Context(), core.ActorFrom(r.Context()), core.Key(r), r.PathValue("id"), body.Version, closed)
			core.Handle(w, r, state, err)
		}))
	}
}
