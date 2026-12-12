package auth

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"testing"
)

func TestSensitiveReadCoversCurrentClinicalFamilyAndFinanceRoutes(t *testing.T) {
	for _, path := range []string{
		"staff/patient-visit-history", "staff/clinical-profiles", "guardian/clinical-profiles",
		"staff/guardians", "staff/bindings", "guardian/children",
		"guardian/profile", "staff/charges", "guardian/charges", "staff/register",
	} {
		r, err := http.NewRequest(http.MethodGet, "http://clinic/api/v1/"+path+"?search=private-name", nil)
		if err != nil {
			t.Fatal(err)
		}
		resource, sensitive := sensitiveReadResource(r)
		if !sensitive || resource != strings.Replace(path, "/", ":", 1) {
			t.Errorf("sensitive route %s missing or unsafe audit label: %q %v", path, resource, sensitive)
		}
	}
}

func TestSensitiveReadAuditOmitsSearchAndFailsClosed(t *testing.T) {
	f := fixture(t)
	reader := f.actor("read-auditor", "staff", []string{"patients.read"})
	f.mux.Handle("GET /api/v1/staff/patients", f.svc.Middleware("patients.read", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, "private medical data") }))
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/patients?search=private-search-name", "", ""), 200)
	var resource string
	if err := f.svc.e.DB.QueryRow("SELECT resource FROM audit WHERE action='data.read' ORDER BY rowid DESC LIMIT 1").Scan(&resource); err != nil || resource != "staff:patients" {
		t.Fatalf("sensitive/query audit label: %q %v", resource, err)
	}
	if _, err := f.svc.e.DB.Exec("CREATE TRIGGER fail_disclosure_audit BEFORE INSERT ON audit WHEN NEW.action='data.read' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END"); err != nil {
		t.Fatal(err)
	}
	// A second reader has no row inside the repeat window, so this read must insert one.
	out := f.request(f.actor("second-read-auditor", "staff", []string{"patients.read"}), "GET", "/api/v1/staff/patients", "", "")
	wantStatus(t, out, 500)
	if strings.Contains(out.Body.String(), "private medical data") {
		t.Fatal("data disclosed despite audit failure")
	}
}
