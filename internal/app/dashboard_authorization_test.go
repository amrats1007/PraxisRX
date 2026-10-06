package app

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestDashboardFinancialAggregatesRequireFinancialAuthority(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, "INSERT INTO patients(id,name,created_at) VALUES('child','Child',?)", core.Now())
	execFixture(t, a, "INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('charge','child','consultation',10000,'fixture',?)", core.Now())
	execFixture(t, a, "INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('payment','child','cash',2500,'fixture',?)", core.Now())
	expected := map[string]float64{"outstandingMinor": 7500, "chargeOutstandingMinor": 10000, "unallocatedCreditMinor": 2500}
	for _, permission := range []string{"", "payments.record", "payments.verify", "refunds.request", "refunds.approve", "refunds.execute", "reports.read"} {
		name := permission
		if name == "" {
			name = "registry-only"
		}
		t.Run(name, func(t *testing.T) {
			permissions := []string{"patients.read"}
			if permission != "" {
				permissions = append(permissions, permission)
			}
			user := fileActor(t, a, strings.ReplaceAll(name, ".", "_"), "staff", permissions)
			response := fileJSON(t, a, user, "GET", "/api/v1/staff/dashboard", "", "")
			fileStatus(t, response, 200)
			dashboard := fileData(t, response)
			if dashboard["patients"] != float64(1) {
				t.Fatal("registry dashboard functionality missing")
			}
			for key, want := range expected {
				value, present := dashboard[key]
				if permission == "" && present {
					t.Fatalf("registry-only staff received %s=%v", key, value)
				}
				if permission != "" && (!present || value != want) {
					t.Fatalf("authorized %s lost %s: got %v want %v", permission, key, value, want)
				}
			}
		})
	}
}
