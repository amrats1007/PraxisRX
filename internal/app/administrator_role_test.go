package app

import "testing"

func TestAdministratorRoleIsImmutableThroughHTTP(t *testing.T) {
	a, administrator, _ := fileFixture(t)
	fileStatus(t, fileJSON(t, a, administrator, "PUT", "/api/v1/staff/system-roles/admin", "edit-admin", `{"version":0,"levels":{"roles":5,"administrators":5}}`), 403)
}
