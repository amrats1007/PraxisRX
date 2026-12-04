package app

import (
	"net/url"
	"slices"
	"testing"
)

func TestStaffMessageSearchPreservesLiteralAndBindingMatches(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	reader := fileActor(t, a, "search-reader", "staff", []string{"messages.read"})
	execFixture(t, a, `UPDATE users SET name='حسام XYZ',name_en=?,phone='+20 100-4432' WHERE id='guardian'`, `YZA MÜNCHEN %_\Report "Beta"`)
	execFixture(t, a, `UPDATE patients SET name='حَمزة منير' WHERE id='child'`)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('unverified','UnverifiedChild','now'),('revoked','RevokedChild','now')`)
	execFixture(t, a, `INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note,revoked_at) VALUES
 ('unverified-binding','guardian','unverified','parent','doctor','','pending',NULL),
 ('revoked-binding','guardian','revoked','parent','doctor','then','expired','now')`)
	fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", "search-question", map[string]string{"body": "Question"}, false), 200)

	assertMatch := func(t *testing.T, route, search string, want bool) {
		t.Helper()
		resp := fileJSON(t, a, doctor, "GET", route+"?q="+url.QueryEscape(search), "", "")
		fileStatus(t, resp, 200)
		items := messageList(t, resp)
		if len(items) > 1 || (len(items) == 1) != want {
			t.Fatalf("search %q wanted match=%t: %s", search, want, resp.Body.String())
		}
		if want && route == "/api/v1/staff/messages" {
			g := items[0]["guardian"].(map[string]any)
			children := g["children"].([]any)
			if g["id"] != "guardian" || len(children) != 1 || children[0].(map[string]any)["id"] != "child" {
				t.Fatalf("unexpected guardian or displayed children: %v", g)
			}
		}
	}
	for _, tc := range []struct {
		search       string
		inbox, start bool
	}{
		{"", true, true},
		{"  سام  ", true, true},
		{"ني", true, true},
		{"منير", true, true},
		{"حمزة", false, false},
		{"mÜnchen", true, true},
		{"münchen", false, false},
		{"XYZA", false, false},
		{`%_\`, true, true},
		{`%_?`, false, false},
		{`rt "be`, true, true},
		{"100-4", true, true},
		{"UnverifiedChild", true, false},
		{"RevokedChild", false, false},
	} {
		t.Run(tc.search, func(t *testing.T) {
			assertMatch(t, "/api/v1/staff/messages", tc.search, tc.inbox)
			assertMatch(t, "/api/v1/staff/messages/guardians", tc.search, tc.start)
		})
	}
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/messages?q=100-4", "", ""), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/messages/guardians?q=100-4", "", ""), 403)

	execFixture(t, a, `UPDATE users SET active=0,phone='0109998877' WHERE id='guardian'; UPDATE patients SET name='New Child Name' WHERE id='child'`)
	assertMatch(t, "/api/v1/staff/messages", "100-4", false)
	assertMatch(t, "/api/v1/staff/messages", "99988", true)
	assertMatch(t, "/api/v1/staff/messages", "New Child", true)
	assertMatch(t, "/api/v1/staff/messages/guardians", "New Child", false)
}

func TestStaffMessageSummaryPreservesPerReaderState(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	colleague := fileActor(t, a, "summary-reader", "staff", []string{"messages.read"})
	assertState := func(viewer fileClient, summaryUnread, awaiting, messageUnread int) {
		t.Helper()
		res := fileJSON(t, a, viewer, "GET", "/api/v1/staff/messages/summary", "", "")
		fileStatus(t, res, 200)
		data := fileData(t, res)
		if data["unread"] != float64(summaryUnread) || data["awaiting"] != float64(awaiting) {
			t.Fatalf("summary want unread=%d awaiting=%d: %v", summaryUnread, awaiting, data)
		}
		res = fileJSON(t, a, viewer, "GET", "/api/v1/staff/messages?filter=unread", "", "")
		fileStatus(t, res, 200)
		items := messageList(t, res)
		if len(items) != summaryUnread || (len(items) > 0 && items[0]["unread"] != float64(messageUnread)) {
			t.Fatalf("inbox want %d conversations, %d messages unread: %v", summaryUnread, messageUnread, items)
		}
		res = fileJSON(t, a, viewer, "GET", "/api/v1/staff/messages?filter=awaiting", "", "")
		fileStatus(t, res, 200)
		if items := messageList(t, res); len(items) != awaiting {
			t.Fatalf("inbox want %d awaiting: %v", awaiting, items)
		}
	}

	assertState(doctor, 0, 0, 0)
	for _, key := range []string{"search-question-one", "search-question-two"} {
		fileStatus(t, messageSend(t, a, guardian, "/api/v1/guardian/messages", key, map[string]string{"body": "Question"}, false), 200)
	}
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/messages/guardian/read", "", `{"seq":1}`), 200)
	assertState(doctor, 1, 1, 1)
	assertState(colleague, 1, 1, 2)

	fileStatus(t, messageSend(t, a, doctor, "/api/v1/staff/messages/guardian", "summary-reply", map[string]string{"body": "Reply"}, false), 200)
	assertState(doctor, 0, 0, 0)
	assertState(colleague, 1, 0, 2)
	fileStatus(t, fileJSON(t, a, colleague, "POST", "/api/v1/staff/messages/guardian/read", "", `{"seq":2}`), 200)
	assertState(colleague, 0, 0, 0)

	// Keep awaiting based on the exact stored last message even if an older
	// database contains guardian rows beyond that conversation pointer.
	execFixture(t, a, `UPDATE family_conversations SET last_seq=1 WHERE guardian_id='guardian'`)
	assertState(doctor, 0, 1, 0)
}

func TestStaffMessageSearchPreservesOrderingAndLimits(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	const numbering = `WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM numbers WHERE n<205) `
	for _, query := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,created_at) SELECT printf('page-%03d',n),'guardian',printf('page-%03d',n),'Shared Name','x','now' FROM numbers`,
		`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) SELECT printf('page-%03d',n),printf('page-%03d',n),'child','parent','doctor','now','checked' FROM numbers`,
		`INSERT INTO family_conversations(id,guardian_id,last_seq,last_message_at,created_at) SELECT printf('chat-%03d',206-n),printf('page-%03d',n),1,CASE WHEN n=1 THEN 'recent' ELSE 'older' END,'now' FROM numbers`,
		`INSERT INTO family_conversation_messages(id,conversation_id,seq,author_id,author_portal,created_at) SELECT printf('msg-%03d',n),printf('chat-%03d',206-n),1,printf('page-%03d',n),'guardian','now' FROM numbers`,
	} {
		execFixture(t, a, numbering+query)
	}
	res := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages?filter=awaiting&q=Shared", "", "")
	fileStatus(t, res, 200)
	inbox := messageList(t, res)
	if len(inbox) != 200 || inbox[0]["id"] != "chat-205" || inbox[1]["id"] != "chat-001" || inbox[199]["id"] != "chat-199" {
		t.Fatalf("unexpected inbox length or order: %d", len(inbox))
	}
	res = fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/guardians?q=Shared", "", "")
	fileStatus(t, res, 200)
	guardians := messageList(t, res)
	ids := make([]string, 0, len(guardians))
	for _, g := range guardians {
		ids = append(ids, g["id"].(string))
	}
	if len(ids) != 30 || ids[0] != "page-001" || ids[29] != "page-030" || !slices.IsSorted(ids) {
		t.Fatalf("unexpected guardian order: %v", ids)
	}
}
