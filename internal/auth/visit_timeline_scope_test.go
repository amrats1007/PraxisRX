package auth

import (
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestVisitTimelineReadRequiresClinicalApplication(t *testing.T) {
	for _, path := range []string{"/api/v1/staff/visits/original/timeline?patientId=alias", "/api/v1/staff/appointments/booked/timeline?patientId=alias", "/api/v1/staff/patient-visit-history?patientId=alias&context=clinical"} {
		r := httptest.NewRequest("GET", path, nil)
		for _, tc := range []struct {
			name    string
			levels  map[string]int
			allowed bool
		}{
			{"clinical", map[string]int{"clinical": 1}, true},
			{"visits only", map[string]int{"visits": 1}, false},
			{"intake only", map[string]int{"intake": 1}, false},
			{"appointments only", map[string]int{"appointments": 1}, false},
			{"denied clinical with visit access", map[string]int{"visits": 5, "clinical": 0}, false},
		} {
			t.Run(tc.name, func(t *testing.T) {
				if got := managedReadAllowed(core.Actor{ApplicationLevels: tc.levels}, r); got != tc.allowed {
					t.Fatalf("timeline admitted=%v, want %v", got, tc.allowed)
				}
			})
		}
	}
}
