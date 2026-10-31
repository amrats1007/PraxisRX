package core_test

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestCurrentApplicationsContainNoRetiredPermissionRequirements(t *testing.T) {
	for _, app := range core.Applications() {
		for _, requirement := range []string{app.Edit, app.Delete} {
			for _, permission := range strings.Split(requirement, "|") {
				if core.RetiredBusinessPermission(permission) {
					t.Errorf("current application %s requires retired permission %s", app.ID, permission)
				}
			}
		}
	}
}

func TestRetiredApplicationsCannotGrantAccessOrAcceptNewLevels(t *testing.T) {
	for _, id := range []string{"payment-channels", "refund-policy", "products", "stock-receipts", "containers", "stock-reconciliation", "stock-movements", "expiry-alerts", "report-stock"} {
		t.Run(id, func(t *testing.T) {
			if err := core.ValidateApplicationLevels(map[string]int{id: 1}); err == nil {
				t.Fatal("retired application accepted a new role grant")
			}
			if core.ApplicationLevel(core.Actor{ID: "admin", Portal: "staff", Permissions: []string{"*"}}, id) != 0 {
				t.Fatal("retired application still grants authority")
			}
			if _, err := core.ApplicationRequirements(id, false); err == nil {
				t.Fatal("retired application can still be closed or opened")
			}
		})
	}
}

func TestStoredRetiredRoleGrantsDoNotBreakCurrentAccountAccess(t *testing.T) {
	_, db := engine(t)
	if _, err := db.Exec(`INSERT INTO system_roles(id,version) VALUES('doctor',1); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','products',5),('doctor','clinic',1)`); err != nil {
		t.Fatal(err)
	}
	role, err := core.ReadSystemRole(t.Context(), db, "doctor")
	if err != nil {
		t.Fatal(err)
	}
	if _, exists := role.Levels["products"]; exists || role.Levels["clinic"] != 1 {
		t.Fatalf("retired role grants remain effective: %+v", role.Levels)
	}
}
