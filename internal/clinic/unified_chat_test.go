package clinic

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func unifiedCall(h *harness, actor, portal, method, path, body, key string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/api/v1/"+portal+"/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: actor, Portal: portal, Permissions: []string{"*"}}))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	return w
}
func unifiedData(t *testing.T, w *httptest.ResponseRecorder) any {
	t.Helper()
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out["data"]
}
func unifiedStaff(t *testing.T, h *harness) {
	t.Helper()
	_, err := h.db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('d','staff','d','Doctor','x','now'),('r','staff','r','Reception','x','now'),('new','staff','new','New doctor','x','now'); INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('d','doctor'),('r','assistant'),('new','assistant');`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestUnifiedChatPrivateFilterIncludesReceivedConversations(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	private := unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat", `{"title":"Received private","memberIds":["s"]}`, "received-private")).(map[string]any)["id"]
	shared := unifiedData(t, unifiedCall(h, "s", "staff", "POST", "chat", `{"title":"My shared inbox","destinationKind":"clinic"}`, "my-shared")).(map[string]any)["id"]
	got := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat?filter=mine", "", "")).([]any)
	found := false
	for _, item := range got {
		thread := item.(map[string]any)
		if thread["id"] == shared {
			t.Fatal("private conversation filter included a shared inbox")
		}
		found = found || thread["id"] == private
	}
	if !found {
		t.Fatal("private conversation received from a colleague disappeared from my conversations")
	}
}

func TestUnifiedChatRoleAccessTracksCurrentRoleAndKeepsCreator(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	w := unifiedCall(h, "g", "guardian", "POST", "chat", `{"title":"Ask doctor","patientId":"p","destinationKind":"role","destinationRoleId":"doctor"}`, "role-thread")
	id := unifiedData(t, w).(map[string]any)["id"].(string)
	unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"Doctor response"}`, "response"))
	var count int
	h.db.QueryRow(`SELECT count(*) FROM chat_members WHERE thread_id=?`, id).Scan(&count)
	if count != 1 {
		t.Fatal("responder became permanent member", count)
	}
	if w = unifiedCall(h, "r", "staff", "GET", "chat/"+id, "", ""); w.Code != 404 {
		t.Fatal("other role saw inbox", w.Code, w.Body.String())
	}
	if _, err := h.db.Exec(`UPDATE staff_workspace_roles SET workspace_role='assistant' WHERE user_id='d'; UPDATE staff_workspace_roles SET workspace_role='doctor' WHERE user_id='new'`); err != nil {
		t.Fatal(err)
	}
	if w = unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"Doctor response"}`, "response"); w.Code != 404 {
		t.Fatal("former role replay", w.Code, w.Body.String())
	}
	unifiedData(t, unifiedCall(h, "new", "staff", "GET", "chat/"+id, "", ""))
	unifiedData(t, unifiedCall(h, "g", "guardian", "GET", "chat/"+id, "", ""))
	own := unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat", `{"title":"Ask team","destinationKind":"clinic"}`, "own-team")).(map[string]any)["id"].(string)
	unifiedData(t, unifiedCall(h, "d", "staff", "GET", "chat/"+own, "", ""))
	if _, err := h.db.Exec(`UPDATE bindings SET revoked_at='now' WHERE id='b'`); err != nil {
		t.Fatal(err)
	}
	if w = unifiedCall(h, "new", "staff", "GET", "chat/"+id, "", ""); w.Code != 404 {
		t.Fatal("revoked original binding", w.Code, w.Body.String())
	}
}

func TestUnifiedChatUnreadOrderAndMonotonicRead(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	id := h.create("chat", `{"title":"Private","memberIds":["d"]}`, "private")
	first := unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"First"}`, "first")).(map[string]any)["id"].(string)
	second := unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"Second"}`, "second")).(map[string]any)["id"].(string)
	summary := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat/summary", "", "")).(map[string]any)
	if summary["unreadCount"] != float64(2) || summary["unreadThreads"] != float64(1) {
		t.Fatal(summary)
	}
	messages := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat/"+id+"/messages", "", "")).([]any)
	if messages[0].(map[string]any)["id"] != second || messages[1].(map[string]any)["id"] != first {
		t.Fatal("equal timestamps lost save order", messages)
	}
	if messages[0].(map[string]any)["sequence"].(float64) <= messages[1].(map[string]any)["sequence"].(float64) {
		t.Fatal(messages)
	}
	read := unifiedData(t, unifiedCall(h, "s", "staff", "POST", "chat/"+id+"/read", `{"messageId":"`+first+`"}`, "")).(map[string]any)
	after := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat/summary", "", "")).(map[string]any)
	if after["unreadCount"] != float64(1) {
		t.Fatal("later message cleared", after)
	}
	next := unifiedData(t, unifiedCall(h, "s", "staff", "POST", "chat/"+id+"/read", `{"messageId":"`+second+`"}`, "")).(map[string]any)
	stale := unifiedData(t, unifiedCall(h, "s", "staff", "POST", "chat/"+id+"/read", `{"messageId":"`+first+`"}`, "")).(map[string]any)
	if stale["lastReadSequence"] != next["lastReadSequence"] || next["lastReadSequence"] == read["lastReadSequence"] {
		t.Fatal("cursor regressed", read, next, stale)
	}
	preview := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat", "", "")).([]any)[0].(map[string]any)
	if preview["lastMessage"].(map[string]any)["body"] != "Second" || preview["unreadCount"] != float64(0) {
		t.Fatal(preview)
	}
	other := unifiedData(t, unifiedCall(h, "d", "staff", "GET", "chat/summary", "", "")).(map[string]any)
	if other["unreadCount"] != float64(0) {
		t.Fatal("own messages unread", other)
	}
}

func TestUnifiedChatDestinationsAndInvalidCreation(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	destinations := unifiedData(t, unifiedCall(h, "g", "guardian", "GET", "chat/destinations?patientId=p", "", "")).([]any)
	if len(destinations) < 3 {
		t.Fatal(destinations)
	}
	for _, body := range []string{`{"title":"Alone"}`, `{"title":"Missing role","destinationKind":"role","destinationRoleId":"absent"}`, `{"title":"Mixed","destinationKind":"clinic","memberIds":["d"]}`} {
		w := unifiedCall(h, "s", "staff", "POST", "chat", body, core.ID())
		if w.Code != 400 && w.Code != 409 {
			t.Fatal("invalid new thread accepted", w.Code, w.Body.String())
		}
	}
	if w := unifiedCall(h, "g", "guardian", "GET", "chat/destinations?patientId=other", "", ""); w.Code != 404 {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestUnifiedChatStaffSharedFamilyKeepsOriginalGuardian(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	id := unifiedData(t, unifiedCall(h, "s", "staff", "POST", "chat", `{"title":"Family team","patientId":"p","guardianId":"g","destinationKind":"clinic"}`, "staff-family-team")).(map[string]any)["id"].(string)
	unifiedData(t, unifiedCall(h, "g", "guardian", "GET", "chat/"+id, "", ""))
	unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"Team response"}`, "team-response"))
	var count int
	h.db.QueryRow(`SELECT count(*) FROM chat_members WHERE thread_id=?`, id).Scan(&count)
	if count != 2 {
		t.Fatal("family anchors or dynamic members changed", count)
	}
	if _, err := h.db.Exec(`UPDATE users SET must_change=1 WHERE id='d'`); err != nil {
		t.Fatal(err)
	}
	if w := unifiedCall(h, "d", "staff", "GET", "chat/"+id, "", ""); w.Code != 404 {
		t.Fatal("restricted role actor", w.Code, w.Body.String())
	}
}

func TestUnifiedChatPreservesLiteralJSONMessageBodies(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	id := h.create("chat", `{"title":"Literal text","memberIds":["d"]}`, "literal-thread")
	for _, body := range []string{"0", "null", `{"value":"one"}`, `["two"]`} {
		payload := core.JSON(map[string]any{"body": body})
		unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", payload, core.ID()))
		messages := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat/"+id+"/messages", "", "")).([]any)
		if messages[0].(map[string]any)["body"] != body {
			t.Fatal("message text decoded as JSON", messages)
		}
		thread := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat/"+id, "", "")).(map[string]any)
		if thread["lastMessage"].(map[string]any)["body"] != body {
			t.Fatal("preview decoded as JSON", thread)
		}
	}
}

func TestUnifiedChatEmptyRoleStopsSendingAndCustomRolesStayDistinct(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	if _, err := h.db.Exec(`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES('custom','doctor','متخصص','Specialist',1); INSERT INTO system_role_memberships(user_id,role_id) VALUES('d','custom')`); err != nil {
		t.Fatal(err)
	}
	id := unifiedData(t, unifiedCall(h, "g", "guardian", "POST", "chat", `{"title":"Specialist","patientId":"p","destinationKind":"role","destinationRoleId":"custom"}`, "custom-thread")).(map[string]any)["id"].(string)
	unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"Specialist response"}`, "special-response"))
	if w := unifiedCall(h, "s", "staff", "GET", "chat/"+id, "", ""); w.Code != 404 {
		t.Fatal("custom role broadened to base", w.Code, w.Body.String())
	}
	if _, err := h.db.Exec(`UPDATE users SET active=0 WHERE id='d'`); err != nil {
		t.Fatal(err)
	}
	w := unifiedCall(h, "g", "guardian", "POST", "chat/"+id+"/messages", `{"body":"New request"}`, "empty-role")
	if w.Code != 409 {
		t.Fatal("empty inbox accepted new send", w.Code, w.Body.String())
	}
	thread := unifiedData(t, unifiedCall(h, "g", "guardian", "GET", "chat/"+id, "", "")).(map[string]any)
	if thread["destinationAvailable"] != false || thread["destinationNameEn"] != "Specialist" {
		t.Fatal(thread)
	}
	if _, err := h.db.Exec(`UPDATE system_role_definitions SET deleted=1 WHERE id='custom'`); err != nil {
		t.Fatal(err)
	}
	thread = unifiedData(t, unifiedCall(h, "g", "guardian", "GET", "chat/"+id, "", "")).(map[string]any)
	if thread["destinationAvailable"] != false || thread["destinationNameEn"] != "Specialist" {
		t.Fatal("deleted inbox lost saved destination", thread)
	}
}

func TestUnifiedChatNewRoleMemberHasIndependentUnreadHistory(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	id := unifiedData(t, unifiedCall(h, "g", "guardian", "POST", "chat", `{"title":"Role history","patientId":"p","destinationKind":"role","destinationRoleId":"doctor"}`, "role-history")).(map[string]any)["id"].(string)
	unifiedData(t, unifiedCall(h, "g", "guardian", "POST", "chat/"+id+"/messages", `{"body":"Question"}`, "history-question"))
	last := unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/messages", `{"body":"Answer"}`, "history-answer")).(map[string]any)["id"].(string)
	unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+id+"/read", `{"messageId":"`+last+`"}`, ""))
	if _, err := h.db.Exec(`UPDATE staff_workspace_roles SET workspace_role='doctor' WHERE user_id='new'`); err != nil {
		t.Fatal(err)
	}
	newSummary := unifiedData(t, unifiedCall(h, "new", "staff", "GET", "chat/summary", "", "")).(map[string]any)
	if newSummary["unreadCount"] != float64(2) {
		t.Fatal("colleague inherited someone else's read state", newSummary)
	}
	oldSummary := unifiedData(t, unifiedCall(h, "d", "staff", "GET", "chat/summary", "", "")).(map[string]any)
	if oldSummary["unreadCount"] != float64(0) {
		t.Fatal(oldSummary)
	}
	other := h.create("chat", `{"title":"Other message","memberIds":["d"]}`, "other-thread")
	foreign := unifiedData(t, unifiedCall(h, "d", "staff", "POST", "chat/"+other+"/messages", `{"body":"Foreign head"}`, "foreign-head")).(map[string]any)["id"].(string)
	if w := unifiedCall(h, "new", "staff", "POST", "chat/"+id+"/read", `{"messageId":"`+foreign+`"}`, ""); w.Code != 404 {
		t.Fatal("accepted another thread's head", w.Code, w.Body.String())
	}
}

func TestUnifiedChatSummaryIncludesThreadsBeyondFirstPage(t *testing.T) {
	h := setup(t)
	unifiedStaff(t, h)
	for _, id := range []string{"one", "two", "three"} {
		if _, err := h.db.Exec(`INSERT INTO chat_threads(id,title,created_by,created_at) VALUES(?,?, 's','same'); INSERT INTO chat_members(thread_id,user_id) VALUES(?,'s'),(?,'d'); INSERT INTO messages(id,thread_id,actor_id,body,created_at) VALUES(?,?,'d','Unread','same')`, id, id, id, id, "m-"+id, id); err != nil {
			t.Fatal(err)
		}
	}
	page := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat?limit=1", "", "")).([]any)
	if len(page) != 1 {
		t.Fatal(page)
	}
	summary := unifiedData(t, unifiedCall(h, "s", "staff", "GET", "chat/summary", "", "")).(map[string]any)
	if summary["unreadCount"] != float64(3) || summary["unreadThreads"] != float64(3) {
		t.Fatal("summary bounded by page", summary)
	}
}
