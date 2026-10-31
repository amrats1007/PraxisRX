package app

import "testing"

func TestAdministratorRoleIsImmutableThroughHTTP(t *testing.T) {
	a, administrator, _ := fileFixture(t)
	fileStatus(t, fileJSON(t, a, administrator, "PUT", "/api/v1/staff/system-roles/admin", "edit-admin", `{"version":0,"levels":{"roles":5,"administrators":5}}`), 403)
	fileStatus(t, fileJSON(t, a, administrator, "POST", "/api/v1/staff/data-access", "close-admin", `{"applicationId":"roles","resourceType":"system-role","resourceId":"admin","version":0,"closed":true}`), 403)
	fileStatus(t, fileJSON(t, a, administrator, "GET", "/api/v1/staff/data-access?applicationId=roles&resourceType=system-role&resourceId=admin", "", ""), 200)
}
