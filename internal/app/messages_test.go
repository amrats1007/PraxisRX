package app

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func messageSend(t *testing.T, a *App, c fileClient, path, key string, fields map[string]string, attach bool) *httptest.ResponseRecorder {
	t.Helper()
	if !attach {
		return messageSendFile(t, a, c, path, key, fields, "", nil)
	}
	var content bytes.Buffer
	if err := png.Encode(&content, image.NewNRGBA(image.Rect(0, 0, 3, 3))); err != nil {
		t.Fatal(err)
	}
	return messageSendFile(t, a, c, path, key, fields, "rash.png", content.Bytes())
}

func messageSendFile(t *testing.T, a *App, c fileClient, path, key string, fields map[string]string, name string, content []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	for name, value := range fields {
		if err := mw.WriteField(name, value); err != nil {
			t.Fatal(err)
		}
	}
	if name != "" {
		part, err := mw.CreateFormFile("file", name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = part.Write(content); err != nil {
			t.Fatal(err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", path, &body)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	r.Header.Set("Idempotency-Key", key)
	r.Header.Set("X-CSRF-Token", c.csrf)
	r.AddCookie(c.cookie)
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	return w
}

func messageList(t *testing.T, w *httptest.ResponseRecorder) []map[string]any {
	t.Helper()
	var v struct{ Data []map[string]any }
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatal(err)
	}
	return v.Data
}

func voiceMessageFixture(samples int) []byte {
	data := make([]byte, 44+samples*2)
	copy(data, "RIFF\x00\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80\x3e\x00\x00\x00\x7d\x00\x00\x02\x00\x10\x00data")
	binary.LittleEndian.PutUint32(data[4:], uint32(len(data)-8))
	binary.LittleEndian.PutUint32(data[40:], uint32(samples*2))
	return data
}

func TestVoiceMessagesUseConversationAttachmentPermissions(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	other := fileActor(t, a, "other-voice-guardian", "guardian", nil)
	for _, kind := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES(?,?,?)", "other-voice-guardian", kind, core.Now())
	}
	reader := fileActor(t, a, "voice-reader", "staff", []string{"messages.read"})
	outsider := fileActor(t, a, "voice-outsider", "staff", []string{"reports.read"})
	const guardianPath = "/api/v1/guardian/messages"
	const staffPath = "/api/v1/staff/messages/guardian"
	const name = "voice-message.wav"
	voice := voiceMessageFixture(1600)
	voice[44] = 60

	sent := messageSendFile(t, a, guardian, guardianPath, "voice-question", map[string]string{"patientId": "child"}, name, voice)
	fileStatus(t, sent, 200)
	guardianFile := fileData(t, sent)["id"].(string)
	retry := messageSendFile(t, a, guardian, guardianPath, "voice-question", map[string]string{"patientId": "child"}, name, voice)
	fileStatus(t, retry, 200)
	if fileData(t, retry)["id"] != guardianFile {
		t.Fatal("retry created a duplicate voice message")
	}
	view := fileJSON(t, a, reader, "GET", staffPath, "", "")
	fileStatus(t, view, 200)
	messages := fileData(t, view)["messages"].([]any)
	if len(messages) != 1 {
		t.Fatalf("expected one voice message, got %d", len(messages))
	}
	message := messages[0].(map[string]any)
	file, _ := message["file"].(map[string]any)
	if file["mediaType"] != "audio/wav" || file["size"] != float64(len(voice)) || message["body"] != "" || message["patientName"] != "Child" {
		t.Fatalf("unexpected voice message: %v", message)
	}
	inbox := fileJSON(t, a, reader, "GET", "/api/v1/staff/messages", "", "")
	fileStatus(t, inbox, 200)
	items := messageList(t, inbox)
	if len(items) != 1 || items[0]["lastMessage"].(map[string]any)["fileMediaType"] != "audio/wav" {
		t.Fatalf("missing voice message preview: %v", items)
	}
	checkPlayback := func(client fileClient, path string) {
		t.Helper()
		response := fileJSON(t, a, client, "GET", path, "", "")
		fileStatus(t, response, 200)
		if response.Header().Get("Content-Type") != "audio/wav" || response.Header().Get("Cache-Control") != "private, no-store" || !bytes.Equal(response.Body.Bytes(), voice) {
			t.Fatalf("unexpected voice media or headers: %v", response.Header())
		}
	}
	checkPlayback(reader, staffPath+"/files/"+guardianFile)
	fileStatus(t, fileJSON(t, a, outsider, "GET", staffPath+"/files/"+guardianFile, "", ""), 403)
	fileStatus(t, fileJSON(t, a, other, "GET", guardianPath+"/files/"+guardianFile, "", ""), 404)
	fileStatus(t, messageSendFile(t, a, reader, staffPath, "read-only", nil, name, voice), 403)

	reply := messageSendFile(t, a, doctor, staffPath, "voice-answer", map[string]string{"body": "Reply"}, name, voice)
	fileStatus(t, reply, 200)
	checkPlayback(guardian, guardianPath+"/files/"+fileData(t, reply)["id"].(string))
}

func TestVoiceMessagesRejectInvalidOrOversizedRecordings(t *testing.T) {
	a, _, guardian := fileFixture(t)
	malformed := voiceMessageFixture(2)
	binary.LittleEndian.PutUint32(malformed[40:], 6)
	for _, tc := range []struct {
		code  string
		voice []byte
	}{
		{"invalid_message_audio", malformed},
		{"invalid_message_audio", voiceMessageFixture(0)},
		{"message_audio_too_long", voiceMessageFixture(5*60*16000 + 1)},
	} {
		t.Run(tc.code, func(t *testing.T) {
			response := messageSendFile(t, a, guardian, "/api/v1/guardian/messages", tc.code, nil, "voice-message.wav", tc.voice)
			fileStatus(t, response, 400)
			var envelope struct{ Error struct{ Code string } }
			if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil || envelope.Error.Code != tc.code {
				t.Fatalf("expected %s, got %s", tc.code, response.Body.String())
			}
		})
	}
	if detail := fileData(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages", "", "")); detail["conversation"] != nil {
		t.Fatal("an invalid voice message created a conversation")
	}
}

func TestStaffMessagesGuardianAvatarFollowsProfileChanges(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	reader := fileActor(t, a, "message-reader", "staff", []string{"messages.read"})
	outsider := fileActor(t, a, "message-outsider", "staff", []string{"reports.read"})
	const path = "/api/v1/staff/messages/guardian/avatar"
	const profile = "/api/v1/guardian/profile/avatar"
	save := func(key string, width int) {
		t.Helper()
		var photo bytes.Buffer
		if err := png.Encode(&photo, image.NewNRGBA(image.Rect(0, 0, width, 4))); err != nil {
			t.Fatal(err)
		}
		body := core.JSON(map[string]string{"avatar": "data:image/png;base64," + base64.StdEncoding.EncodeToString(photo.Bytes())})
		fileStatus(t, fileJSON(t, a, guardian, "PUT", profile, key, body), 200)
	}
	read := func(client fileClient, width int) {
		t.Helper()
		response := fileJSON(t, a, client, "GET", path, "", "")
		fileStatus(t, response, 200)
		avatar, _ := fileData(t, response)["avatar"].(string)
		encoded, ok := strings.CutPrefix(avatar, "data:image/png;base64,")
		photo, decodeErr := base64.StdEncoding.DecodeString(encoded)
		cfg, err := png.DecodeConfig(bytes.NewReader(photo))
		if !ok || decodeErr != nil || err != nil || cfg.Width != width || response.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unexpected message avatar: width=%d, error=%v, headers=%v", cfg.Width, err, response.Header())
		}
	}
	fileStatus(t, fileJSON(t, a, doctor, "GET", path, "", ""), 404)
	save("avatar-first", 3)
	read(doctor, 3)
	fileStatus(t, fileJSON(t, a, reader, "GET", path, "", ""), 404)
	fileStatus(t, fileJSON(t, a, outsider, "GET", path, "", ""), 403)
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "avatar-conversation", map[string]string{"body": "Hello"}, false), 200)
	read(reader, 3)
	save("avatar-replacement", 5)
	read(reader, 5)
	inbox := messageList(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/messages", "", ""))
	if len(inbox) != 1 || inbox[0]["guardian"].(map[string]any)["hasAvatar"] != true {
		t.Fatalf("inbox does not indicate the saved photo: %v", inbox)
	}
	fileStatus(t, fileJSON(t, a, guardian, "PUT", profile, "avatar-removal", `{"avatar":""}`), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", path, "", ""), 404)
	thread := fileData(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/messages/guardian", "", ""))
	if thread["guardian"].(map[string]any)["hasAvatar"] != false {
		t.Fatal("thread still indicates a photo after deletion")
	}
	for _, tc := range []struct {
		actor core.Actor
		want  int
	}{
		{core.Actor{ID: "message-reader", Portal: "staff", Permissions: []string{"messages.read"}}, 3},
		{core.Actor{ID: "message-outsider", Portal: "staff", Permissions: []string{"reports.read"}}, 0},
	} {
		events, _, err := a.eventList(t.Context(), tc.actor, 0)
		if err != nil {
			t.Fatal(err)
		}
		var count int
		for _, event := range events {
			if event.Action == "conversation.avatar.changed" {
				if event.Resource != "messages" {
					t.Fatal("avatar event exposes the account identifier")
				}
				count++
			}
		}
		if count != tc.want {
			t.Errorf("%s received %d avatar updates, want %d", tc.actor.ID, count, tc.want)
		}
	}
}

func TestGuardianAndClinicTeamExchangeMessages(t *testing.T) {
	a, doctor, guardian := fileFixture(t)

	empty := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages", "", "")
	fileStatus(t, empty, 200)
	if fileData(t, empty)["conversation"] != nil {
		t.Fatal("a guardian without messages already has a conversation")
	}

	sent := messageSend(t, a, guardian, "/api/v1/guardian/messages", "first-message", map[string]string{"body": "  Is the clinic open on Friday?  ", "patientId": "child"}, false)
	fileStatus(t, sent, 200)
	first := fileData(t, sent)
	if first["seq"].(float64) != 1 {
		t.Fatal("first message sequence", first)
	}
	replay := messageSend(t, a, guardian, "/api/v1/guardian/messages", "first-message", map[string]string{"body": "  Is the clinic open on Friday?  ", "patientId": "child"}, false)
	fileStatus(t, replay, 200)
	if fileData(t, replay)["id"] != first["id"] {
		t.Fatal("an idempotent retry created another message")
	}

	inbox := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages", "", "")
	fileStatus(t, inbox, 200)
	items := messageList(t, inbox)
	if len(items) != 1 || items[0]["unread"].(float64) != 1 || items[0]["awaitingReply"] != true {
		t.Fatal("inbox does not show the waiting guardian", inbox.Body.String())
	}
	children := items[0]["guardian"].(map[string]any)["children"].([]any)
	if len(children) != 1 || children[0].(map[string]any)["name"] != "Child" {
		t.Fatal("inbox does not identify the guardian's children", items[0])
	}
	summary := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/summary", "", "")
	fileStatus(t, summary, 200)
	if s := fileData(t, summary); s["unread"].(float64) != 1 || s["awaiting"].(float64) != 1 {
		t.Fatal("summary", s)
	}

	thread := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/guardian", "", "")
	fileStatus(t, thread, 200)
	detail := fileData(t, thread)
	messages := detail["messages"].([]any)
	if len(messages) != 1 || messages[0].(map[string]any)["body"] != "Is the clinic open on Friday?" || messages[0].(map[string]any)["patientName"] != "Child" {
		t.Fatal("conversation detail", thread.Body.String())
	}
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/messages/guardian/read", "", `{"seq":1}`), 200)

	reply := messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "reply", map[string]string{"body": "Yes, from 10:00. Please send a photo."}, true)
	fileStatus(t, reply, 200)
	replyID := fileData(t, reply)["id"].(string)

	view := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages", "", "")
	fileStatus(t, view, 200)
	detail = fileData(t, view)
	messages = detail["messages"].([]any)
	if len(messages) != 2 || detail["unread"].(float64) != 1 || detail["counterpartReadSeq"].(float64) < 1 {
		t.Fatal("guardian view", view.Body.String())
	}
	file, _ := messages[1].(map[string]any)["file"].(map[string]any)
	if file == nil || file["mediaType"] != "image/png" || messages[1].(map[string]any)["own"] != false {
		t.Fatal("clinic attachment missing", messages[1])
	}
	download := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages/files/"+replyID, "", "")
	fileStatus(t, download, 200)
	if download.Header().Get("Content-Type") != "image/png" || download.Body.Len() == 0 {
		t.Fatal("guardian could not download the clinic attachment")
	}

	// Each side's bell rings only for the other side's messages.
	g := core.Actor{ID: "guardian", Portal: "guardian"}
	staff := core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}}
	colleague := core.Actor{ID: "colleague", Portal: "staff", Permissions: []string{"*"}}
	event := Event{Action: "conversation.message", Resource: "guardian"}
	if _, visible, _ := a.conversationEvent(g, "doctor", event); !visible {
		t.Fatal("guardian is not notified of the clinic reply")
	}
	if _, visible, _ := a.conversationEvent(staff, "guardian", event); !visible {
		t.Fatal("team is not notified of the guardian message")
	}
	if _, visible, _ := a.conversationEvent(colleague, "doctor", event); visible {
		t.Fatal("a colleague's reply rings the whole team's bell")
	}
	if _, visible, _ := a.conversationEvent(core.Actor{ID: "other", Portal: "guardian"}, "doctor", event); visible {
		t.Fatal("another guardian is notified of this conversation")
	}

	// Resolving conversations is retired: the endpoint and filter are gone.
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/messages/guardian/status", "close", `{"status":"closed"}`), 404)
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages?filter=closed", "", ""), 400)
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "follow-up", map[string]string{"body": "Thank you"}, false), 200)
	awaiting := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages?filter=awaiting&q=Chi", "", "")
	fileStatus(t, awaiting, 200)
	if list := messageList(t, awaiting); len(list) != 1 || list[0]["awaitingReply"] != true || list[0]["status"] != nil {
		t.Fatal("the guardian's follow-up is not awaiting a reply", awaiting.Body.String())
	}
}

func TestMessagesStayWithinEachGuardiansConversation(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	other := fileActor(t, a, "other", "guardian", []string{})
	for _, kind := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('other',?,?)", kind, core.Now())
	}
	outsider := fileActor(t, a, "outsider", "staff", []string{"reports.read"})

	sent := messageSend(t, a, guardian, "/api/v1/guardian/messages", "private", map[string]string{"body": "Private question"}, true)
	fileStatus(t, sent, 200)
	id := fileData(t, sent)["id"].(string)

	own := fileJSON(t, a, other, "GET", "/api/v1/guardian/messages", "", "")
	fileStatus(t, own, 200)
	if fileData(t, own)["conversation"] != nil {
		t.Fatal("another guardian sees this conversation")
	}
	fileStatus(t, fileJSON(t, a, other, "GET", "/api/v1/guardian/messages/files/"+id, "", ""), 404)
	fileStatus(t, messageSend(t, a, other, "/api/v1/guardian/messages", "tag-child", map[string]string{"body": "About my child", "patientId": "child"}, false), 400)
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "blank", map[string]string{"body": "   "}, false), 400)

	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/other", "unlinked", map[string]string{"body": "Hello"}, false), 400)
	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/doctor", "staff-target", map[string]string{"body": "Hello"}, false), 404)

	fileStatus(t, fileJSON(t, a, outsider, "GET", "/api/v1/staff/messages", "", ""), 403)
	fileStatus(t, fileJSON(t, a, outsider, "GET", "/api/v1/staff/messages/guardian", "", ""), 403)
	fileStatus(t, messageSend(t, a, outsider, "/api/v1/staff/messages/guardian", "outsider-reply", map[string]string{"body": "Hi"}, false), 403)

	guardians := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/guardians?q=Chi", "", "")
	fileStatus(t, guardians, 200)
	if list := messageList(t, guardians); len(list) != 1 || list[0]["id"] != "guardian" {
		t.Fatal("directory must list only guardians with verified children", guardians.Body.String())
	}
}

func TestMessageAttachmentQuotaPreservesTextAndExistingFiles(t *testing.T) {
	a, staff, guardian := fileFixture(t)
	const path = "/api/v1/guardian/messages"
	first := messageSend(t, a, guardian, path, "first-file", nil, true)
	fileStatus(t, first, 200)
	id := fileData(t, first)["id"].(string)
	execFixture(t, a, "UPDATE family_conversation_messages SET file_size=? WHERE id=?", 250<<20, id)

	fileStatus(t, messageSend(t, a, guardian, path, "next-file", nil, true), 429)
	execFixture(t, a, "UPDATE family_conversation_messages SET file_size=? WHERE id=?", int64(2)<<30, id)
	fileStatus(t, messageSend(t, a, staff, "/api/v1/staff/messages/guardian", "clinic-limit", nil, true), 429)
	fileStatus(t, messageSend(t, a, guardian, path, "text-at-cap", map[string]string{"body": "Please call when you can."}, false), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path+"/files/"+id, "", ""), 200)
	var saved int
	if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM family_conversation_messages WHERE file_blob_key IS NOT NULL").Scan(&saved); err != nil || saved != 1 {
		t.Fatalf("expected one retained attachment, got %d (%v)", saved, err)
	}
}

func TestConversationPulsesReachOnlyTheirAudience(t *testing.T) {
	g := core.Actor{ID: "guardian", Portal: "guardian"}
	other := core.Actor{ID: "other", Portal: "guardian"}
	staff := core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}}
	outsider := core.Actor{ID: "outsider", Portal: "staff", Permissions: []string{"reports.read"}}
	update := conversationPulse{Action: "conversation.updated", Resource: "c", GuardianID: "guardian", ActorID: "doctor", Portal: "staff"}
	if !pulseVisible(g, update) || pulseVisible(other, update) || !pulseVisible(staff, update) || pulseVisible(outsider, update) {
		t.Fatal("update pulse audience")
	}
	typing := conversationPulse{Action: "conversation.typing", Resource: "c", GuardianID: "guardian", ActorID: "doctor", Portal: "staff", Name: "Dr"}
	if !pulseVisible(g, typing) || pulseVisible(staff, typing) {
		t.Fatal("typing pulse must reach the guardian but not echo to its author")
	}
	hub := &pulseHub{wake: make(chan struct{})}
	start, wake := hub.cursor()
	hub.publish(update)
	select {
	case <-wake:
	default:
		t.Fatal("publish does not wake waiting sockets")
	}
	if pulses, cursor := hub.since(start); len(pulses) != 1 || cursor != start+1 {
		t.Fatal("pulse history", pulses, cursor)
	}
}

func scopedMessageRequest(t *testing.T, a *App, c fileClient, method, path, scope, body string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	r.Header.Set("Idempotency-Key", "scoped-"+method+path+scope)
	r.Header.Set("X-CSRF-Token", c.csrf)
	if scope != "" {
		r.Header.Set("X-PraxisRX-Application", scope)
	}
	r.AddCookie(c.cookie)
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	return w
}

func TestManagedRolesUseTheMessagesWorkspaceApplication(t *testing.T) {
	a, _, guardian := fileFixture(t)
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('assistant',1),('doctor',1)")
	execFixture(t, a, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES('assistant','patients',3),('assistant','messages',3),('doctor','patients',3),('doctor','messages',1)")
	execFixture(t, a, "INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('assistant','reception/patients','patients',3),('assistant','reception/messages','messages',3),('doctor','doctor/patients','patients',3),('doctor','doctor/messages','messages',1)")
	reception := fileActor(t, a, "reception", "staff", []string{})
	reader := fileActor(t, a, "reader", "staff", []string{})
	execFixture(t, a, "INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('reception','assistant'),('reader','doctor')")
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "managed-question", map[string]string{"body": "Question"}, false), 200)

	fileStatus(t, scopedMessageRequest(t, a, reception, "GET", "/api/v1/staff/messages", "", ""), 403)
	fileStatus(t, scopedMessageRequest(t, a, reception, "GET", "/api/v1/staff/messages", "reception/patients", ""), 403)
	inbox := scopedMessageRequest(t, a, reception, "GET", "/api/v1/staff/messages", "reception/messages", "")
	fileStatus(t, inbox, 200)
	if len(messageList(t, inbox)) != 1 {
		t.Fatal("managed reception account does not see the inbox", inbox.Body.String())
	}

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	mw.WriteField("body", "Answer")
	mw.Close()
	send := func(c fileClient, key string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/v1/staff/messages/guardian", bytes.NewReader(body.Bytes()))
		r.Header.Set("Content-Type", mw.FormDataContentType())
		r.Header.Set("Idempotency-Key", key)
		r.Header.Set("X-CSRF-Token", c.csrf)
		r.Header.Set("X-PraxisRX-Application", map[bool]string{true: "reception/messages", false: "doctor/messages"}[c.cookie == reception.cookie])
		r.AddCookie(c.cookie)
		w := httptest.NewRecorder()
		a.Handler("development").ServeHTTP(w, r)
		return w
	}
	fileStatus(t, send(reception, "managed-answer"), 200)

	// A read-only grant shows the conversation but cannot reply.
	fileStatus(t, scopedMessageRequest(t, a, reader, "GET", "/api/v1/staff/messages/guardian", "doctor/messages", ""), 200)
	fileStatus(t, send(reader, "read-only-answer"), 403)

	staff := core.Actor{ID: "reader", Portal: "staff", ApplicationLevels: map[string]int{"messages": 1}}
	if _, visible, _ := a.conversationEvent(staff, "guardian", Event{Action: "conversation.message", Resource: "guardian"}); !visible {
		t.Fatal("read-only team member is not notified of guardian messages")
	}
	if _, visible, _ := a.conversationEvent(core.Actor{ID: "x", Portal: "staff", ApplicationLevels: map[string]int{"patients": 3}}, "guardian", Event{Action: "conversation.message", Resource: "guardian"}); visible {
		t.Fatal("account without the messages application is notified")
	}
}
