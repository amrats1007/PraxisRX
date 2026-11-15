package documents

import (
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"time"
)

func (s *Service) documentBudget(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		select {
		case s.workSlots <- struct{}{}:
			defer func() { <-s.workSlots }()
		default:
			w.Header().Set("Retry-After", "2")
			core.Fail(w, r, core.E("document_work_busy", 503))
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), time.Minute)
		defer cancel()
		if ctx.Err() != nil {
			core.Fail(w, r, core.E("document_work_cancelled", 408))
			return
		}
		next(w, r.WithContext(ctx))
	}
}

func reportApplication(kind string) string {
	switch kind {
	case "visits", "appointments", "no-shows", "noShows", "patient-volume", "patientVolume", "daily-visits":
		return "report-visits"
	case "queue":
		return "report-queue"
	case "payments", "charges", "refunds", "outstanding", "allocations", "payment-allocations", "financial":
		return "report-finance"
	case "diagnoses", "vaccinations", "workload", "doctorWorkload":
		return "report-clinical"
	}
	return ""
}

func (s *Service) authorizeReport(r *http.Request, audit bool) error {
	application := reportApplication(r.URL.Query().Get("report"))
	if application == "" {
		return core.E("invalid_report", 400)
	}
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" {
		return core.E("forbidden", 403)
	}
	levels := map[string]int{application: 1}
	if audit {
		return s.e.AuditAccess(r.Context(), actor, core.PermissionRequirements{"reports.read"}, levels, "data.export", "report:"+application)
	}
	return s.e.CheckApplicationPermissions(r.Context(), actor, core.PermissionRequirements{"reports.read"}, levels)
}

func heavyDocumentRoute(path string) bool {
	return strings.HasSuffix(path, "/preview") || strings.HasSuffix(path, "/test") || strings.HasSuffix(path, "/print") || strings.HasSuffix(path, "/export")
}
