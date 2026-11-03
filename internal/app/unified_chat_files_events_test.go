package app

import (
	"bytes"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// Unlike clinical fixture uploads, internal messaging files have no patient.
func chatPNG(t *testing.T, a *App, c fileClient, key string, fields map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var content, body bytes.Buffer
	if err := png.Encode(&content, image.NewNRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	mw := multipart.NewWriter(&body)
	part, err := mw.CreateFormFile("file", "chat.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = part.Write(content.Bytes()); err != nil {
		t.Fatal(err)
	}
	for name, value := range fields {
		if err = mw.WriteField(name, value); err != nil {
			t.Fatal(err)
		}
	}
	if err = mw.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/v1/"+c.portal+"/attachments", &body)
	r.Header.Set("Content-Type", mw.FormDataContentType())
	r.Header.Set("Idempotency-Key", key)
	r.Header.Set("X-CSRF-Token", c.csrf)
	r.AddCookie(c.cookie)
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	return w
}

func TestInternalChatFilesNeedOnlyCurrentThreadAccess(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	sender := managedLockActor(t, a, "chat-sender", map[string]int{})
	outsider := managedLockActor(t, a, "chat-outsider", map[string]int{})
	created := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "internal-files", `{"title":"Internal files","memberIds":["doctor"]}`)
	fileStatus(t, created, 200)
	thread := fileData(t, created)["id"].(string)
	upload := chatPNG(t, a, sender, "internal-file", map[string]string{"threadId": thread})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	var patientIsNull bool
	if err := a.Engine.DB.QueryRow("SELECT patient_id IS NULL FROM attachments WHERE id=?", id).Scan(&patientIsNull); err != nil || !patientIsNull {
		t.Fatal("internal file must preserve its absent patient anchor", patientIsNull, err)
	}
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments/"+id, "", ""), 200)
	listed := fileJSON(t, a, sender, "GET", "/api/v1/staff/attachments?threadId="+thread, "", "")
	fileStatus(t, listed, 200)
	if !strings.Contains(listed.Body.String(), id) || !strings.Contains(listed.Body.String(), `"patientId":""`) {
		t.Fatal("internal thread file missing from list", listed.Body.String())
	}
	fileStatus(t, fileJSON(t, a, outsider, "GET", "/api/v1/staff/attachments?threadId="+thread, "", ""), 404)
	fileStatus(t, fileJSON(t, a, outsider, "GET", "/api/v1/staff/attachments/"+id, "", ""), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments", "", ""), 400)
	fileStatus(t, chatPNG(t, a, sender, "unanchored", nil), 403)
	fileStatus(t, chatPNG(t, a, doctor, "mismatched-patient", map[string]string{"patientId": "child", "threadId": thread}), 404)
	fileStatus(t, chatPNG(t, a, sender, "mixed-patientless", map[string]string{"recordId": "record", "threadId": thread}), 403)
	execFixture(t, a, "DELETE FROM chat_members WHERE thread_id=? AND user_id='chat-sender'", thread)
	fileStatus(t, chatPNG(t, a, sender, "internal-file", map[string]string{"threadId": thread}), 404)
}

func TestChatEventsRecheckMembershipBeforeActorShortcut(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	sender := managedLockActor(t, a, "event-sender", map[string]int{})
	created := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "event-thread", `{"title":"Events","memberIds":["doctor"]}`)
	fileStatus(t, created, 200)
	thread := fileData(t, created)["id"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat/"+thread+"/messages", "event-message", `{"body":"Synthetic event"}`), 200)
	actor := core.Actor{ID: "event-sender", Portal: "staff"}
	if !a.visibleEvent(t.Context(), actor, "doctor", "chat.message", thread) {
		t.Fatal("active member cannot see thread event")
	}
	execFixture(t, a, "DELETE FROM chat_members WHERE thread_id=? AND user_id='event-sender'", thread)
	if a.visibleEvent(t.Context(), actor, actor.ID, "chat.message", thread) {
		t.Fatal("former author retained thread event access")
	}
}

func TestManagedChatProjectionDoesNotExposeOtherThreadsOrReadReceipts(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	sender := managedLockActor(t, a, "projection-sender", map[string]int{})
	managedLockActor(t, a, "projection-outsider", map[string]int{})
	created := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "projection-thread", `{"title":"Projection","memberIds":["doctor"]}`)
	fileStatus(t, created, 200)
	thread := fileData(t, created)["id"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat/"+thread+"/messages", "projection-message", `{"body":"Synthetic projection"}`), 200)
	outsider := core.Actor{ID: "projection-outsider", Portal: "staff", ApplicationLevels: map[string]int{}}
	if _, visible, err := a.projectEvent(t.Context(), outsider, "doctor", Event{Action: "chat.message", Resource: thread}); err != nil || visible {
		t.Fatal("managed outsider received conversation event", visible, err)
	}
	member := core.Actor{ID: "projection-sender", Portal: "staff", ApplicationLevels: map[string]int{}}
	if _, visible, err := a.projectEvent(t.Context(), member, "doctor", Event{Action: "chat.read", Resource: thread}); err != nil || visible {
		t.Fatal("personal read invalidation reached another member", visible, err)
	}
	if _, visible, err := a.projectEvent(t.Context(), member, member.ID, Event{Action: "chat.read", Resource: thread}); err != nil || !visible {
		t.Fatal("personal read invalidation missing for reader", visible, err)
	}
	if _, visible, err := a.projectNotification(t.Context(), member, notificationSource{Actor: member.ID, Event: Event{Action: "chat.read", Resource: thread}}); err != nil || visible {
		t.Fatal("read invalidation created a bell notification", visible, err)
	}
}

func TestChatReceiptProjectionSeparatesCommandsWithEqualTimestamps(t *testing.T) {
	a, _, _ := fileFixture(t)
	sender := managedLockActor(t, a, "receipt-sender", map[string]int{})
	managedLockActor(t, a, "receipt-outsider", map[string]int{})
	a.Engine.Now = func() time.Time { return time.Date(2026, 11, 2, 12, 0, 0, 0, time.UTC) }
	first := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "receipt-first", `{"title":"First","memberIds":["doctor"]}`)
	fileStatus(t, first, 200)
	thread := fileData(t, first)["id"].(string)
	second := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "receipt-second", `{"title":"Second","memberIds":["receipt-outsider"]}`)
	fileStatus(t, second, 200)
	otherThread := fileData(t, second)["id"].(string)
	fileStatus(t, chatPNG(t, a, sender, "receipt-file-first", map[string]string{"threadId": thread}), 200)
	fileStatus(t, chatPNG(t, a, sender, "receipt-file-second", map[string]string{"threadId": otherThread}), 200)
	rows, err := a.Engine.DB.Query(`SELECT seq,id,action,resource,created_at FROM outbox WHERE actor_id='receipt-sender' AND action IN ('chat.create','attachment.upload') ORDER BY seq`)
	if err != nil {
		t.Fatal(err)
	}
	var events []Event
	for rows.Next() {
		var event Event
		if err := rows.Scan(&event.Seq, &event.ID, &event.Action, &event.Resource, &event.CreatedAt); err != nil {
			rows.Close()
			t.Fatal(err)
		}
		events = append(events, event)
	}
	err = rows.Err()
	rows.Close()
	if err != nil || len(events) != 4 {
		t.Fatal("expected two conversation and two upload events", len(events), err)
	}
	reader := core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}}
	for i, event := range events {
		projected, visible, err := a.projectEvent(t.Context(), reader, "receipt-sender", event)
		wantVisible := i == 0 || i == 2
		if err != nil || visible != wantVisible || visible && projected.Resource != thread {
			t.Fatalf("event %d (%s) projected=%+v visible=%t want=%t err=%v", i, event.Action, projected, visible, wantVisible, err)
		}
	}
}

func TestSharedRoleFilesAndEventsUseCurrentRoleAfterReply(t *testing.T) {
	a, _, _ := fileFixture(t)
	enableFixtureNotifications(t, a)
	sender := managedLockActor(t, a, "role-initiator", map[string]int{})
	responder := managedLockActor(t, a, "role-responder", map[string]int{})
	managedLockActor(t, a, "role-newcomer", map[string]int{})
	execFixture(t, a, `INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('role-responder','doctor'),('role-newcomer','assistant')`)
	created := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "role-files", `{"title":"Doctor inbox","destinationKind":"role","destinationRoleId":"doctor"}`)
	fileStatus(t, created, 200)
	thread := fileData(t, created)["id"].(string)
	upload := chatPNG(t, a, sender, "role-file", map[string]string{"threadId": thread})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, responder, "GET", "/api/v1/staff/attachments/"+id, "", ""), 200)
	fileStatus(t, fileJSON(t, a, responder, "POST", "/api/v1/staff/chat/"+thread+"/messages", "role-reply", `{"body":"Synthetic role response"}`), 200)
	actor := core.Actor{ID: "role-responder", Portal: "staff", ApplicationLevels: map[string]int{}}
	if _, visible, err := a.projectEvent(t.Context(), actor, "role-initiator", Event{Action: "chat.message", Resource: thread}); err != nil || !visible {
		t.Fatal("current role member lost live conversation", visible, err)
	}
	feed := fileJSON(t, a, responder, "GET", "/api/v1/staff/notifications?limit=1&channel=bell", "", "")
	fileStatus(t, feed, 200)
	if fileData(t, feed)["unread"] == float64(0) {
		t.Fatal("eligible role member did not receive conversation notifications", feed.Body.String())
	}
	execFixture(t, a, `UPDATE staff_workspace_roles SET workspace_role='assistant' WHERE user_id='role-responder'; UPDATE staff_workspace_roles SET workspace_role='doctor' WHERE user_id='role-newcomer'`)
	fileStatus(t, fileJSON(t, a, responder, "GET", "/api/v1/staff/attachments/"+id, "", ""), 404)
	fileStatus(t, fileJSON(t, a, responder, "GET", "/api/v1/staff/attachments?threadId="+thread, "", ""), 404)
	fileStatus(t, chatPNG(t, a, responder, "lost-role", map[string]string{"threadId": thread}), 404)
	for _, action := range []string{"chat.message", "chat.read"} {
		if _, visible, err := a.projectEvent(t.Context(), actor, actor.ID, Event{Action: action, Resource: thread}); err != nil || visible {
			t.Fatal("former responder retained its authored event", action, visible, err)
		}
	}
	feed = fileJSON(t, a, responder, "GET", "/api/v1/staff/notifications?limit=1&channel=bell", "", "")
	fileStatus(t, feed, 200)
	if fileData(t, feed)["unread"] != float64(0) || len(fileData(t, feed)["items"].([]any)) != 0 {
		t.Fatal("former role retained feed or unread badge", feed.Body.String())
	}
	newcomer := core.Actor{ID: "role-newcomer", Portal: "staff", ApplicationLevels: map[string]int{}}
	var createdAt string
	if err := a.Engine.DB.QueryRow(`SELECT created_at FROM commands WHERE actor_id='role-initiator' AND command_key='role-files'`).Scan(&createdAt); err != nil {
		t.Fatal(err)
	}
	if _, visible, err := a.projectEvent(t.Context(), newcomer, "role-initiator", Event{Action: "chat.create", Resource: "", CreatedAt: createdAt}); err != nil || !visible {
		t.Fatal("new role member did not resolve internal creation receipt", visible, err)
	}
}

func TestSharedChatAttachmentWritesRejectUnavailableDestinationAndReplay(t *testing.T) {
	for _, tc := range []struct {
		name        string
		destination string
		unavailable string
	}{
		{"empty-role", `"destinationKind":"role","destinationRoleId":"attachment-role"`, `DELETE FROM system_role_memberships WHERE user_id='attachment-responder'`},
		{"deleted-role", `"destinationKind":"role","destinationRoleId":"attachment-role"`, `UPDATE system_role_definitions SET deleted=1 WHERE id='attachment-role'`},
		{"empty-clinic", `"destinationKind":"clinic"`, `UPDATE users SET active=0 WHERE portal='staff'`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a, _, guardian := fileFixture(t)
			managedLockActor(t, a, "attachment-responder", map[string]int{})
			execFixture(t, a, `INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES('attachment-role','doctor','متخصص','Specialist',1); INSERT INTO system_role_memberships(user_id,role_id) VALUES('attachment-responder','attachment-role')`)
			created := fileJSON(t, a, guardian, "POST", "/api/v1/guardian/chat", "available-thread", `{"title":"Available destination","patientId":"child",`+tc.destination+`}`)
			fileStatus(t, created, 200)
			thread := fileData(t, created)["id"].(string)
			fields := map[string]string{"threadId": thread}
			upload := filePNG(t, a, guardian, "available-upload", fields)
			fileStatus(t, upload, 200)
			attachment := fileData(t, upload)["id"].(string)
			message := fileJSON(t, a, guardian, "POST", "/api/v1/guardian/chat/"+thread+"/messages", "available-message", `{"body":"Synthetic message before destination becomes unavailable"}`)
			fileStatus(t, message, 200)
			execFixture(t, a, tc.unavailable)
			fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/chat/"+thread+"/messages", "unavailable-message", `{"body":"Must not send to an unavailable destination"}`), 409)
			for _, command := range []string{"new-upload", "available-upload"} {
				t.Run(command, func(t *testing.T) {
					out := filePNG(t, a, guardian, command, fields)
					fileStatus(t, out, 409)
					if !strings.Contains(out.Body.String(), `"code":"chat_destination_unavailable"`) {
						t.Fatal("attachment should use the text-send destination error", out.Body.String())
					}
				})
			}
			var count int
			if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM attachments WHERE thread_id=?`, thread).Scan(&count); err != nil || count != 1 {
				t.Fatal("unavailable upload changed saved attachment history", count, err)
			}
			fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments?patientId=child&threadId="+thread, "", ""), 200)
			fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+attachment, "", ""), 200)
			fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/chat/"+thread+"/read", "", core.JSON(map[string]any{"messageId": fileData(t, message)["id"]})), 200)
			execFixture(t, a, `UPDATE users SET active=1 WHERE portal='staff'; UPDATE system_role_definitions SET deleted=0 WHERE id='attachment-role'; INSERT OR IGNORE INTO system_role_memberships(user_id,role_id) VALUES('attachment-responder','attachment-role')`)
			fileStatus(t, filePNG(t, a, guardian, "restored-upload", fields), 200)
		})
	}
}
