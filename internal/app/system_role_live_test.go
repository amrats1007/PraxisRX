package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/misktech/praxisrx/internal/core"
)

func TestFixedGuardianExistingEventConnectionClosesWhenAccountIsDisabled(t *testing.T) {
	a, _, guardian := fileFixture(t)
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',1)")
	execFixture(t, a, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-chat',1)")
	server := httptest.NewServer(a.Handler("development"))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, strings.Replace(server.URL, "http://", "ws://", 1)+"/api/v1/guardian/events", &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {guardian.cookie.Name + "=" + guardian.cookie.Value}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	execFixture(t, a, "UPDATE system_role_grants SET level=0 WHERE role_id='guardian' AND application_id='guardian-chat'")
	me := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/auth/me", "", "")
	fileStatus(t, me, 200)
	levels := fileData(t, me)["actor"].(map[string]any)["applicationLevels"].(map[string]any)
	for _, app := range core.GuardianApplicationCatalog() {
		if levels[app.ID] != float64(1) {
			t.Fatalf("stored reduction changed the fixed guardian session: %s", me.Body.String())
		}
	}
	execFixture(t, a, "UPDATE users SET active=0 WHERE id='guardian'")
	for {
		_, raw, err := conn.Read(ctx)
		if err != nil {
			if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
				t.Fatalf("disabled guardian connection did not close with a policy violation: %v", err)
			}
			fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/auth/me", "", ""), 401)
			return
		}
		var event Event
		if err = json.Unmarshal(raw, &event); err != nil {
			t.Fatal(err)
		}
		if event.Action == "session.changed" {
			t.Fatal("historical role reduction changed fixed guardian authority")
		}
	}
}

func TestGuardianSharedRoleFilesCannotCrossFeatureScopes(t *testing.T) {
	a, _, _ := fileFixture(t)
	execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('shared-note','child','note','{}','saved','doctor','now')")
	chatOnly := core.Actor{ID: "guardian", Portal: "guardian", ApplicationLevels: map[string]int{"guardian-chat": 1}}
	if err := a.fileScope(t.Context(), a.Engine.DB, chatOnly, "child", "shared-note", "", "", "doctor", false); err == nil {
		t.Fatal("chat feature exposed a medical-record attachment")
	}
	recordsOnly := core.Actor{ID: "guardian", Portal: "guardian", ApplicationLevels: map[string]int{"guardian-records": 1}}
	if err := a.fileScope(t.Context(), a.Engine.DB, recordsOnly, "child", "", "", "", "guardian", false); err == nil {
		t.Fatal("medical-record feature exposed an unrelated standalone upload")
	}
	if err := a.fileScope(t.Context(), a.Engine.DB, recordsOnly, "child", "shared-note", "", "", "doctor", false); err != nil {
		t.Fatalf("permitted medical-record attachment unavailable: %v", err)
	}
}

func TestFixedGuardianPartialHistoricalRoleCanListClinicalAttachments(t *testing.T) {
	a, staff, guardian := fileFixture(t)
	execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('record-only','child','note','{}','saved','doctor','now')")
	upload := filePNG(t, a, staff, "record-only-file", map[string]string{"recordId": "record-only"})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',1)")
	execFixture(t, a, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-records',1)")
	result := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments?patientId=child", "", "")
	fileStatus(t, result, 200)
	if !strings.Contains(result.Body.String(), id) {
		t.Fatal("fixed guardian list omitted its permitted clinical attachment")
	}
}

func TestGuardianSharedRoleHidesDisabledFeatureEvents(t *testing.T) {
	a, _, _ := fileFixture(t)
	execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('event-note','child','note','{}','saved','doctor','now')")
	user := core.Actor{ID: "guardian", Portal: "guardian", ApplicationLevels: map[string]int{"guardian-chat": 1}}
	for _, event := range []Event{{Action: "record.restrict", Resource: "event-note"}, {Action: "holiday.calendar.changed", Resource: "calendar"}} {
		_, visible, err := a.projectEvent(t.Context(), user, "doctor", event)
		if err != nil || visible {
			t.Fatalf("disabled feature event visible: %s visible=%v error=%v", event.Action, visible, err)
		}
	}
	_, visible, err := a.projectEvent(t.Context(), user, "doctor", Event{Action: "binding.revoke", Resource: "binding"})
	if err != nil || !visible {
		t.Fatalf("binding revocation must still invalidate cached family data: %v", err)
	}
	user.ApplicationLevels = map[string]int{"guardian-children": 0}
	for _, event := range []Event{{Action: "patient.update", Resource: "child"}, {Action: "child.request", Resource: "guardian"}, {Action: "binding.verify", Resource: "binding"}} {
		_, visible, err := a.projectEvent(t.Context(), user, "guardian", event)
		// Messaging is intrinsic and still needs current bound child/link identity.
		want := event.Action != "child.request"
		if err != nil || visible != want {
			t.Fatalf("optional feature revocation changed messaging identity access: %s visible=%v want=%v error=%v", event.Action, visible, want, err)
		}
	}
	_, visible, err = a.projectEvent(t.Context(), user, "guardian", Event{Action: "profile.update", Resource: "guardian"})
	if err != nil || !visible {
		t.Fatal("personal profile updates must remain available with all optional features disabled")
	}
}
