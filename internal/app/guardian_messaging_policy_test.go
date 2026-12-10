package app

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func setGuardianMessaging(t *testing.T, a *App, value string) {
	t.Helper()
	execFixture(t, a, `INSERT INTO settings(key,value,version,updated_at) VALUES('security',json_object('guardianPortalEnabled',json('true'),'guardianMessages',json(?)),1,'now')
		ON CONFLICT(key) DO UPDATE SET value=json_set(value,'$.guardianMessages',json(?))`, value, value)
}

func messagingPolicyOf(t *testing.T, a *App, c fileClient, path string) map[string]any {
	t.Helper()
	out := fileJSON(t, a, c, "GET", path, "", "")
	fileStatus(t, out, 200)
	policy, _ := fileData(t, out)["policy"].(map[string]any)
	if policy == nil {
		t.Fatal("conversation has no messaging policy", out.Body.String())
	}
	return policy
}

func TestGuardianMessagingDefaultsKeepEverythingAllowed(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	policy := messagingPolicyOf(t, a, guardian, "/api/v1/guardian/messages")
	if policy["mode"] != "enabled" || policy["canSend"] != true || policy["photos"] != true || policy["files"] != true || policy["voice"] != true || policy["workingHoursOnly"] != false {
		t.Fatal("default policy changed existing behaviour", policy)
	}
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "default-photo", map[string]string{"body": "photo"}, true), 200)
	fileStatus(t, messageSendFile(t, a, guardian, "/api/v1/guardian/messages", "default-voice", nil, "voice.wav", voiceMessageFixture(1600)), 200)
	if staff := messagingPolicyOf(t, a, doctor, "/api/v1/staff/messages/guardian"); staff["canSend"] != true {
		t.Fatal("team cannot send by default", staff)
	}
	public := fileJSON(t, a, fileClient{}, "GET", "/api/v1/public/clinic", "", "")
	if fileData(t, public)["guardianMessagesEnabled"] != true {
		t.Fatal("public data hides messages by default", public.Body.String())
	}
}

func TestDisabledGuardianMessagingHidesTheAppAndMakesTheInboxReadOnly(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "before-off", map[string]string{"body": "Hello"}, false), 200)
	setGuardianMessaging(t, a, `{"mode":"disabled","photos":true,"files":true,"voice":true,"workingHoursOnly":false}`)

	me := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/auth/me", "", "")
	fileStatus(t, me, 200)
	if !strings.Contains(me.Body.String(), `"guardian-messages":0`) {
		t.Fatal("guardian session still grants messages", me.Body.String())
	}
	for _, path := range []string{"/api/v1/guardian/messages", "/api/v1/guardian/messages/summary"} {
		fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 403)
	}
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "while-off", map[string]string{"body": "Hello again"}, false), 403)

	thread := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/guardian", "", "")
	fileStatus(t, thread, 200)
	if len(fileData(t, thread)["messages"].([]any)) != 1 {
		t.Fatal("team lost the conversation history", thread.Body.String())
	}
	if policy := messagingPolicyOf(t, a, doctor, "/api/v1/staff/messages/guardian"); policy["canSend"] != false || policy["reason"] != "guardianMessagesDisabled" {
		t.Fatal("team inbox is not read-only", policy)
	}
	reply := messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "reply-off", map[string]string{"body": "Reply"}, false)
	fileStatus(t, reply, 403)
	if !strings.Contains(reply.Body.String(), "guardian_messages_disabled") {
		t.Fatal(reply.Body.String())
	}
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/messages/guardian/typing", "", `{}`), 403)
	public := fileJSON(t, a, fileClient{}, "GET", "/api/v1/public/clinic", "", "")
	if fileData(t, public)["guardianMessagesEnabled"] != false {
		t.Fatal("public data still advertises messages", public.Body.String())
	}

	// Turning messages back on restores both sides.
	setGuardianMessaging(t, a, `{"mode":"enabled","photos":true,"files":true,"voice":true,"workingHoursOnly":false}`)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages", "", ""), 200)
	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "reply-on", map[string]string{"body": "Reply"}, false), 200)
}

func TestReadOnlyGuardianMessagingLetsOnlyTheTeamSend(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	setGuardianMessaging(t, a, `{"mode":"readOnly","photos":true,"files":true,"voice":true,"workingHoursOnly":false}`)
	policy := messagingPolicyOf(t, a, guardian, "/api/v1/guardian/messages")
	if policy["canSend"] != false || policy["reason"] != "readOnly" {
		t.Fatal("guardian composer stays open", policy)
	}
	sent := messageSend(t, a, guardian, "/api/v1/guardian/messages", "read-only", map[string]string{"body": "Hello"}, false)
	fileStatus(t, sent, 403)
	if !strings.Contains(sent.Body.String(), "guardian_messages_read_only") {
		t.Fatal(sent.Body.String())
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/messages/typing", "", `{}`), 403)
	staff := messagingPolicyOf(t, a, doctor, "/api/v1/staff/messages/guardian")
	if staff["canSend"] != true || staff["mode"] != "readOnly" {
		t.Fatal("team policy", staff)
	}
	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "announce", map[string]string{"body": "Clinic notice"}, false), 200)
	view := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages", "", "")
	fileStatus(t, view, 200)
	if len(fileData(t, view)["messages"].([]any)) != 1 {
		t.Fatal("guardian cannot read the team message", view.Body.String())
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/messages/read", "", `{"seq":1}`), 200)
}

func TestGuardianMessagingAttachmentTypes(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	setGuardianMessaging(t, a, `{"mode":"enabled","photos":false,"files":true,"voice":false,"workingHoursOnly":false}`)
	for _, tc := range []struct {
		key, name string
		content   []byte
	}{
		{"no-voice", "voice.wav", voiceMessageFixture(1600)},
	} {
		out := messageSendFile(t, a, guardian, "/api/v1/guardian/messages", tc.key, nil, tc.name, tc.content)
		fileStatus(t, out, 400)
		if !strings.Contains(out.Body.String(), "message_attachment_type_disabled") {
			t.Fatal(out.Body.String())
		}
	}
	photo := messageSend(t, a, guardian, "/api/v1/guardian/messages", "no-photo", map[string]string{"body": "photo"}, true)
	fileStatus(t, photo, 400)
	if !strings.Contains(photo.Body.String(), "message_attachment_type_disabled") {
		t.Fatal(photo.Body.String())
	}
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "text-only", map[string]string{"body": "Text stays allowed"}, false), 200)
	// Team attachments are never restricted.
	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "team-photo", map[string]string{"body": "photo"}, true), 200)
	policy := messagingPolicyOf(t, a, guardian, "/api/v1/guardian/messages")
	if policy["photos"] != false || policy["files"] != true || policy["voice"] != false {
		t.Fatal("guardian policy does not report attachment types", policy)
	}
}

func TestGuardianMessagingDuringWorkingHoursOnly(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO settings(key,value,version,updated_at) VALUES('schedule',json(?),1,'now') ON CONFLICT(key) DO UPDATE SET value=json_set(value,'$.weeklyHours',json(?))`,
		`{"opens":"09:00","closes":"17:00","days":[2],"weeklyHours":[{"day":2,"opens":"09:00","closes":"17:00"}],"visitTypes":[]}`, `[{"day":2,"opens":"09:00","closes":"17:00"}]`)
	setGuardianMessaging(t, a, `{"mode":"enabled","photos":true,"files":true,"voice":true,"workingHoursOnly":true}`)
	cairo := time.FixedZone("Cairo", 2*60*60)
	// 2026-12-08 is a Tuesday (weekday 2).
	now := time.Date(2026, 12, 8, 18, 0, 0, 0, cairo)
	a.Engine.Now = func() time.Time { return now }

	policy := messagingPolicyOf(t, a, guardian, "/api/v1/guardian/messages")
	if policy["canSend"] != false || policy["reason"] != "outsideHours" || policy["changesAt"] == nil {
		t.Fatal("closed clinic accepts guardian messages", policy)
	}
	opens, err := time.Parse(time.RFC3339Nano, policy["changesAt"].(string))
	if err != nil || !opens.Equal(time.Date(2026, 12, 15, 9, 0, 0, 0, cairo)) {
		t.Fatal("next opening", policy["changesAt"], err)
	}
	closed := messageSend(t, a, guardian, "/api/v1/guardian/messages", "after-hours", map[string]string{"body": "Hello"}, false)
	fileStatus(t, closed, 409)
	if !strings.Contains(closed.Body.String(), "messages_outside_hours") {
		t.Fatal(closed.Body.String())
	}
	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "team-after-hours", map[string]string{"body": "Reply"}, false), 200)

	now = time.Date(2026, 12, 8, 10, 0, 0, 0, cairo)
	policy = messagingPolicyOf(t, a, guardian, "/api/v1/guardian/messages")
	if policy["canSend"] != true {
		t.Fatal("open clinic refuses guardian messages", policy)
	}
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "in-hours", map[string]string{"body": "Hello"}, false), 200)
}

func TestGuardianMessagingRechecksPolicyInsideTheSendTransaction(t *testing.T) {
	a, _, guardian := fileFixture(t)
	user := core.Actor{}
	a.mux.Handle("POST /api/v1/guardian/test-messaging-race", a.Auth.Middleware("", func(w http.ResponseWriter, r *http.Request) {
		user = core.ActorFrom(r.Context())
		setGuardianMessaging(t, a, `{"mode":"readOnly","photos":true,"files":true,"voice":true,"workingHoursOnly":false}`)
		_, err := a.Engine.Command(r.Context(), user, "messaging-race", "conversation.message", user.ID, map[string]any{}, func(tx *sql.Tx) (any, error) {
			return nil, a.requireMessagingSend(r.Context(), tx, user, a.Engine.CommandTime(tx), "")
		})
		core.Handle(w, r, nil, err)
	}))
	out := fileJSON(t, a, guardian, "POST", "/api/v1/guardian/test-messaging-race", "race", `{}`)
	fileStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "guardian_messages_read_only") {
		t.Fatal(out.Body.String())
	}
}

func TestGuardianMessagingSettingIsValidatedAndPublishesAPolicyEvent(t *testing.T) {
	a, staff, _ := fileFixture(t)
	var version int64
	if err := a.Engine.DB.QueryRow("SELECT COALESCE((SELECT version FROM settings WHERE key='security'),0)").Scan(&version); err != nil {
		t.Fatal(err)
	}
	save := func(key string, messages any) *httptest.ResponseRecorder {
		return fileJSON(t, a, staff, "PUT", "/api/v1/staff/settings/security", key, core.JSON(map[string]any{"version": version, "value": map[string]any{"guardianPortalEnabled": true, "sessionMinutes": 480, "guardianSessionMinutes": 240, "guardianMessages": messages}}))
	}
	for i, invalid := range []any{
		map[string]any{"mode": "paused", "photos": true, "files": true, "voice": true, "workingHoursOnly": false},
		map[string]any{"mode": "enabled", "photos": true, "files": true, "voice": true},
		map[string]any{"mode": "enabled", "photos": "yes", "files": true, "voice": true, "workingHoursOnly": false},
		map[string]any{"mode": "enabled", "photos": true, "files": true, "voice": true, "workingHoursOnly": false, "extra": 1},
	} {
		fileStatus(t, save("invalid-"+string(rune('a'+i)), invalid), 400)
	}
	out := save("valid", map[string]any{"mode": "readOnly", "photos": false, "files": true, "voice": true, "workingHoursOnly": true})
	fileStatus(t, out, 200)
	var events int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='messaging.policy.changed'`).Scan(&events); err != nil || events != 1 {
		t.Fatalf("policy change event: %d, %v", events, err)
	}
	// Saving the security setting without changing messages publishes nothing new.
	version++
	fileStatus(t, fileJSON(t, a, staff, "PUT", "/api/v1/staff/settings/security", "sessions", core.JSON(map[string]any{"version": version, "value": map[string]any{"guardianPortalEnabled": true, "sessionMinutes": 300, "guardianSessionMinutes": 240, "guardianMessages": map[string]any{"mode": "readOnly", "photos": false, "files": true, "voice": true, "workingHoursOnly": true}}})), 200)
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='messaging.policy.changed'`).Scan(&events); err != nil || events != 1 {
		t.Fatalf("unchanged messages published an event: %d, %v", events, err)
	}

	event := Event{Action: "messaging.policy.changed", Resource: "security"}
	for _, tc := range []struct {
		actor core.Actor
		want  bool
	}{
		{core.Actor{ID: "guardian", Portal: "guardian", ApplicationLevels: map[string]int{"guardian-messages": 1}}, true},
		{core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}}, true},
		{core.Actor{ID: "reports", Portal: "staff", Permissions: []string{"reports.read"}}, false},
	} {
		projected, visible, err := a.projectEvent(t.Context(), tc.actor, "admin", event)
		if err != nil || visible != tc.want || visible && projected.Resource != "messages" {
			t.Fatalf("%s: visible=%v resource=%s err=%v", tc.actor.ID, visible, projected.Resource, err)
		}
	}
}

func TestGuardianTestResultMessageStillReachesTheTeamWhileMessagingIsOff(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	stamp := core.Now()
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('rx-visit','child','consult','normal','now','now',1,'[]','now')`)
	execFixture(t, a, `INSERT INTO test_orders(id,patient_id,visit_id,name,category,created_at) VALUES('picked','child','rx-visit','CBC-sentinel','lab',?)`, stamp)
	execFixture(t, a, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx','child','rx-visit','prescription','{"medicines":[{"name":"Drug","amount":1,"unit":"ml","schedule":"daily"}],"selectedTestOrderIds":["picked"]}','saved','doctor',?)`, stamp)
	setGuardianMessaging(t, a, `{"mode":"disabled","photos":true,"files":true,"voice":true,"workingHoursOnly":false}`)
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/test-orders/picked/submit-result", "send-result", `{"result":"Hemoglobin 12.1"}`), 200)
	thread := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/guardian", "", "")
	fileStatus(t, thread, 200)
	messages := fileData(t, thread)["messages"].([]any)
	if len(messages) != 1 || !strings.Contains(messages[0].(map[string]any)["body"].(string), "CBC-sentinel") {
		t.Fatal("test result message did not reach the team", thread.Body.String())
	}
}
