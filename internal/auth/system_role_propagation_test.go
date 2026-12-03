package auth

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/operations"
)

type propagationMember struct {
	id       string
	portal   string
	role     string
	sessions []authClient
}

// This fixture uses the production account, login, role-save and protected-read
// handlers. Only the first administrator and policy publications are seeded.
func TestSystemRoleChangesPropagateToAllExistingAndFutureAccounts(t *testing.T) {
	for _, roleID := range []string{"doctor", "assistant"} {
		t.Run(roleID, func(t *testing.T) {
			f := fixture(t)
			owner := f.actor("owner", "staff", []string{"*"})
			if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
				t.Fatal(err)
			}
			operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
			clinic.New(f.svc.e).Register(f.mux, f.svc.Middleware)
			for _, kind := range []string{"terms", "privacy", "refund"} {
				publishPolicyFixture(t, f, kind, kind, 1)
			}
			assertPropagationCatalog(t, f, owner)

			// Clinics that saved these roles before independent workspace
			// applications keep one shared matrix.
			if _, err := f.db.Exec("DELETE FROM system_role_scope_grants"); err != nil {
				t.Fatal(err)
			}
			original := readPropagationRole(t, f, roleID)
			editor := owner
			var sibling propagationMember
			siblingRoleID := "assistant"
			if roleID == siblingRoleID {
				siblingRoleID = "doctor"
			}
			sibling = createPropagationMember(t, f, owner, siblingRoleID, "unaffected-sibling")
			members := []propagationMember{
				createPropagationMember(t, f, editor, roleID, "existing-one"),
				createPropagationMember(t, f, editor, roleID, "existing-two"),
			}
			siblingRole := readPropagationRole(t, f, siblingRoleID)

			assertMembers := func(want core.SystemRole, status int) {
				t.Helper()
				for _, member := range members {
					assertPropagationMember(t, f, member, want.Levels, status)
				}
				assertPropagationMember(t, f, sibling, siblingRole.Levels, 200)
				if got := readPropagationRole(t, f, siblingRoleID); !reflect.DeepEqual(got, siblingRole) {
					t.Fatalf("saving %s changed sibling %s: before=%+v after=%+v", roleID, siblingRoleID, siblingRole, got)
				}
			}
			assertMembers(original, 200)

			revoked := clonePropagationLevels(original.Levels)
			revoked["patients"] = 0
			saved := savePropagationRole(t, f, editor, roleID, original.Version, revoked, "revoke")
			assertMembers(saved, 403)

			// A stale version must fail atomically for every existing session.
			stale := f.request(editor, "PUT", "/api/v1/staff/system-roles/"+roleID, "stale-save", core.JSON(map[string]any{"version": original.Version, "levels": original.Levels}))
			wantStatus(t, stale, 409)
			if got := readPropagationRole(t, f, roleID); !reflect.DeepEqual(got, saved) {
				t.Fatalf("stale save changed role: before=%+v after=%+v", saved, got)
			}
			assertMembers(saved, 403)

			// Account creation and both logins occur after the changed matrix
			// was committed, without any account-specific permission payload.
			future := createPropagationMember(t, f, editor, roleID, "created-after-revoke")
			members = append(members, future)
			assertMembers(saved, 403)

			restored := savePropagationRole(t, f, editor, roleID, saved.Version, original.Levels, "restore")
			assertMembers(restored, 200)
			// A second future account also inherits the restored configuration.
			members = append(members, createPropagationMember(t, f, editor, roleID, "created-after-restore"))
			assertMembers(restored, 200)

			// Startup is part of the real initialization path and must preserve
			// the saved versions and the sessions' current shared authority.
			if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
				t.Fatal(err)
			}
			if got := readPropagationRole(t, f, roleID); !reflect.DeepEqual(got, restored) {
				t.Fatalf("initialization reset edited role: before=%+v after=%+v", restored, got)
			}
			assertMembers(restored, 200)
		})
	}
}

func TestSystemRoleRejectedAdministratorChangePreservesEverySession(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	original := readPropagationRole(t, f, "admin")
	members := []propagationMember{
		{id: "owner", portal: "staff", role: "admin", sessions: []authClient{owner}},
		createPropagationMember(t, f, owner, "admin", "first-admin"),
		createPropagationMember(t, f, owner, "admin", "second-admin"),
	}
	levels := clonePropagationLevels(original.Levels)
	levels["roles"] = 0
	out := f.request(owner, "PUT", "/api/v1/staff/system-roles/admin", "remove-all-administrators", core.JSON(map[string]any{"version": original.Version, "levels": levels}))
	wantStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "protected_system_role") {
		t.Fatalf("shared administrator continuity failed for another reason: %s", out.Body.String())
	}
	if got := readPropagationRole(t, f, "admin"); !reflect.DeepEqual(got, original) {
		t.Fatalf("rejected change partially saved role: before=%+v after=%+v", original, got)
	}
	for _, member := range members {
		assertPropagationMember(t, f, member, original.Levels, 200)
	}
}

func TestFixedGuardianRoleRejectsChangesAndKeepsEverySession(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	clinic.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	for _, kind := range []string{"terms", "privacy", "refund"} {
		publishPolicyFixture(t, f, kind, kind, 1)
	}
	members := []propagationMember{
		createPropagationMember(t, f, owner, "guardian", "first-guardian"),
		createPropagationMember(t, f, owner, "guardian", "second-guardian"),
	}
	// Older grant rows saved while the role was editable no longer apply.
	if _, err := f.db.Exec("UPDATE system_role_grants SET level=0 WHERE role_id='guardian'"); err != nil {
		t.Fatal(err)
	}
	original := readPropagationRole(t, f, "guardian")
	for _, app := range core.GuardianApplicationCatalog() {
		if original.Levels[app.ID] != 1 {
			t.Fatalf("historical grant reduced fixed guardian %s: %+v", app.ID, original)
		}
	}
	levels := clonePropagationLevels(original.Levels)
	levels["guardian-payments"] = 0
	out := f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "reduce-guardian", core.JSON(map[string]any{"version": original.Version, "levels": levels}))
	wantStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "protected_system_role") {
		t.Fatalf("guardian change failed for another reason: %s", out.Body.String())
	}
	members = append(members, createPropagationMember(t, f, owner, "guardian", "future-guardian"))
	for _, member := range members {
		for _, session := range member.sessions {
			me := f.request(session, "GET", "/api/v1/guardian/auth/me", "", "")
			wantStatus(t, me, 200)
			actor := data(t, me)["actor"].(map[string]any)
			if permissions := actor["permissions"].([]any); len(permissions) != 0 {
				t.Fatalf("guardian inherited staff permissions: %v", permissions)
			}
			if actor["applicationLevels"].(map[string]any)["guardian-payments"] != float64(1) {
				t.Fatalf("guardian %s lost a fixed feature: %v", member.id, actor["applicationLevels"])
			}
			wantStatus(t, f.request(session, "GET", "/api/v1/staff/system-roles", "", ""), 401)
		}
	}
	if got := readPropagationRole(t, f, "guardian"); !reflect.DeepEqual(got, original) {
		t.Fatalf("rejected change altered the guardian role: before=%+v after=%+v", original, got)
	}
}

func createPropagationMember(t *testing.T, f *authFixture, owner authClient, roleID, label string) propagationMember {
	t.Helper()
	portal, path := "staff", "/api/v1/staff/users"
	password := "PropagationPassword123!"
	username := roleID + "." + label
	body := map[string]any{"portal": portal, "workspaceRole": roleID, "username": username, "name": label, "password": password}
	if roleID == "guardian" {
		portal, path = "guardian", "/api/v1/staff/guardian-accounts"
		body = map[string]any{"name": label, "phone": "01011111111", "identity": "synthetic-" + label, "address": "Synthetic address", "allowSharedPhone": true}
	}
	created := f.request(owner, "POST", path, "create-"+roleID+"-"+label, core.JSON(body))
	wantStatus(t, created, 200)
	value := data(t, created)
	user := value["user"].(map[string]any)
	m := propagationMember{id: user["id"].(string), portal: portal, role: roleID}
	username = user["username"].(string)
	if portal == "guardian" {
		password = value["temporaryPassword"].(string)
	}
	login := func(secret string) authClient {
		t.Helper()
		response := f.request(authClient{}, "POST", "/api/v1/"+portal+"/auth/login", "", core.JSON(map[string]string{"username": username, "password": secret}))
		wantStatus(t, response, 200)
		return responseClient(t, response)
	}
	first := login(password)
	if portal == "guardian" {
		password = "GuardianPropagation123!"
		changed := f.request(first, "POST", "/api/v1/guardian/auth/change-password", "activate-"+m.id, core.JSON(map[string]string{"password": password}))
		wantStatus(t, changed, 200)
		first = responseClient(t, changed)
		ack := f.request(first, "POST", "/api/v1/guardian/policies/acknowledge", "ack-"+m.id, `{"policyIds":["terms","privacy","refund"]}`)
		wantStatus(t, ack, 200)
	}
	m.sessions = []authClient{first, login(password)}
	if m.sessions[0].cookie.Value == m.sessions[1].cookie.Value {
		t.Fatal("fixture did not create distinct concurrent sessions")
	}
	return m
}

func assertPropagationMember(t *testing.T, f *authFixture, member propagationMember, levels map[string]int, readStatus int) {
	t.Helper()
	for index, session := range member.sessions {
		me := f.request(session, "GET", "/api/v1/"+member.portal+"/auth/me", "", "")
		wantStatus(t, me, 200)
		var response struct {
			Data struct {
				Actor core.Actor `json:"actor"`
			} `json:"data"`
		}
		if err := json.Unmarshal(me.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		actor := response.Data.Actor
		if actor.ID != member.id || !reflect.DeepEqual(actor.ApplicationLevels, levels) {
			t.Fatalf("%s %s session %d did not refresh identical shared matrix: actor=%+v want=%v", member.role, member.id, index, actor, levels)
		}
		if member.portal == "staff" && actor.WorkspaceRole != member.role {
			t.Fatalf("role changed during permission propagation: got=%s want=%s", actor.WorkspaceRole, member.role)
		}
		path := "/api/v1/staff/patients"
		if member.portal == "guardian" {
			path = "/api/v1/guardian/charges"
		}
		out := f.request(session, "GET", path, "", "")
		if out.Code != readStatus {
			t.Fatalf("%s %s session %d protected read: want=%d got=%d body=%s", member.role, member.id, index, readStatus, out.Code, out.Body.String())
		}
	}
}

func readPropagationRole(t *testing.T, f *authFixture, id string) core.SystemRole {
	t.Helper()
	role, err := core.ReadSystemRole(t.Context(), f.db, id)
	if err != nil {
		t.Fatal(err)
	}
	return role
}

func savePropagationRole(t *testing.T, f *authFixture, editor authClient, id string, version int64, levels map[string]int, label string) core.SystemRole {
	t.Helper()
	out := f.request(editor, "PUT", "/api/v1/staff/system-roles/"+id, fmt.Sprintf("%s-%s-%d", label, id, version), core.JSON(map[string]any{"version": version, "levels": levels}))
	wantStatus(t, out, 200)
	var response struct {
		Data core.SystemRole `json:"data"`
	}
	if err := json.Unmarshal(out.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if response.Data.ID != id || !response.Data.Configured || response.Data.Version != version+1 || !reflect.DeepEqual(response.Data.Levels, levels) {
		t.Fatalf("save did not return the exact versioned role: %+v want levels=%v", response.Data, levels)
	}
	return response.Data
}

func clonePropagationLevels(levels map[string]int) map[string]int {
	out := make(map[string]int, len(levels))
	for application, level := range levels {
		out[application] = level
	}
	return out
}

func assertPropagationCatalog(t *testing.T, f *authFixture, owner authClient) {
	t.Helper()
	out := f.request(owner, "GET", "/api/v1/staff/system-roles", "", "")
	wantStatus(t, out, 200)
	var response struct {
		Data []core.SystemRole `json:"data"`
	}
	if err := json.Unmarshal(out.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	want := []struct{ id, name string }{{"doctor", "Doctor"}, {"assistant", "Reception"}, {"admin", "System Administrator"}, {"management", "Administration"}, {"guardian", "Guardian"}}
	if len(response.Data) != len(want) {
		t.Fatalf("catalog has %d roles, want %d", len(response.Data), len(want))
	}
	for index, role := range response.Data {
		if role.ID != want[index].id || role.NameEn != want[index].name || !role.Configured || role.Version != 1 {
			t.Fatalf("unexpected initialized role at %d: %+v", index, role)
		}
	}
}
