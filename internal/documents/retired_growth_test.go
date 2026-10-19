package documents

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGrowthRoutesAreRemoved(t *testing.T) {
	mux := http.NewServeMux()
	New(nil, nil).Register(mux, func(_ string, next http.HandlerFunc) http.Handler { return next })
	for _, tc := range []struct{ method, path string }{
		{"GET", "/staff/patients/p/growth"},
		{"GET", "/staff/growth-packs"},
		{"POST", "/staff/growth-packs"},
		{"POST", "/staff/growth-packs/p/validate"},
		{"POST", "/staff/growth-packs/p/activate"},
		{"POST", "/staff/patients/p/growth-reports"},
		{"GET", "/staff/growth-reports/p"},
	} {
		request := httptest.NewRequest(tc.method, "/api/v1"+tc.path, nil)
		if _, pattern := mux.Handler(request); pattern != "" {
			t.Errorf("retired growth route still registered: %s %s (%s)", tc.method, tc.path, pattern)
		}
	}
	if _, pattern := mux.Handler(httptest.NewRequest("GET", "/api/v1/staff/print-templates", nil)); pattern == "" {
		t.Fatal("unrelated document route removed")
	}
}
