package clinic

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	_ "time/tzdata"
)

func (s *Service) registerReports(mux *http.ServeMux, mw core.Middleware) {
	s.route(mux, mw, "GET", "staff/reports", "reports.read", false, s.reports)
	s.route(mux, mw, "GET", "staff/reports/collections", "reports.read", false, s.collections)
	s.route(mux, mw, "GET", "staff/reports/collections/export", "reports.read", false, s.collectionsExport)
	s.route(mux, mw, "GET", "staff/clinic-settings", "clinical.read", false, func(w http.ResponseWriter, r *http.Request) {
		list, err := rows(r.Context(), s.E.DB, "SELECT key,value,version,updated_at FROM settings WHERE key IN ('clinic','schedule','vitals') ORDER BY key")
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		out := map[string]any{}
		for _, item := range list {
			var v any
			if err := json.Unmarshal([]byte(item["value"].(string)), &v); err != nil {
				core.Fail(w, r, core.E("settings_invalid", 409))
				return
			}
			out[item["key"].(string)] = v
		}
		core.Reply(w, 200, out)
	})
}
func (s *Service) reports(w http.ResponseWriter, r *http.Request) {
	out, err := ReportData(r.Context(), s.E, r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	core.Handle(w, r, projectReportApplications(core.ActorFrom(r.Context()), out), err)
}
