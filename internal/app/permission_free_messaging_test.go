package app

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPermissionFreeMessagingKeepsMembershipAndClinicalBoundaries(t *testing.T) {
	a, doctor, parent := fileFixture(t)
	sender := managedLockActor(t, a, "sender", map[string]int{})
	outsider := managedLockActor(t, a, "outsider", map[string]int{})
	staff := fileJSON(t, a, sender, "GET", "/api/v1/staff/chat/staff", "", "")
	fileStatus(t, staff, 200)
	if !strings.Contains(staff.Body.String(), "doctor") || strings.Contains(staff.Body.String(), "permissions") || strings.Contains(staff.Body.String(), "username") {
		t.Fatalf("recipient directory: %s", staff.Body.String())
	}
	fileStatus(t, fileJSON(t, a, sender, "GET", "/api/v1/staff/users", "", ""), 403)
	created := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat", "zero-grants-thread", `{"title":"Staff conversation","memberIds":["doctor"]}`)
	fileStatus(t, created, 200)
	id := fileData(t, created)["id"].(string)
	fileStatus(t, fileJSON(t, a, sender, "POST", "/api/v1/staff/chat/"+id+"/messages", "zero-grants-send", `{"body":"Synthetic message"}`), 200)
	fileStatus(t, fileJSON(t, a, outsider, "GET", "/api/v1/staff/chat/"+id+"/messages", "", ""), 404)
	fileStatus(t, fileJSON(t, a, sender, "POST", "/api/v1/staff/chat/"+id+"/save-clinical", "no-clinical", `{"kind":"note","messageId":"none"}`), 403)
	family := fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat", "family-thread", `{"title":"Family conversation","patientId":"child","guardianId":"guardian","memberIds":["sender"]}`)
	fileStatus(t, family, 200)
	familyID := fileData(t, family)["id"].(string)
	// Optional guardian applications can be disabled while messaging stays available.
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',7)")
	fileStatus(t, fileJSON(t, a, doctor, "PUT", "/api/v1/staff/system-roles/guardian", "no-guardian-grants", `{"version":7,"levels":{}}`), 200)
	fileStatus(t, fileJSON(t, a, parent, "POST", "/api/v1/guardian/chat/"+familyID+"/messages", "guardian-without-grants", `{"body":"Synthetic family message"}`), 200)
	fileStatus(t, fileJSON(t, a, parent, "POST", "/api/v1/guardian/chat", "guardian-new-thread", `{"title":"New family conversation","patientId":"child","memberIds":["sender"]}`), 200)
	execFixture(t, a, "DELETE FROM chat_members WHERE thread_id=? AND user_id='sender'", familyID)
	fileStatus(t, fileJSON(t, a, sender, "POST", "/api/v1/staff/chat/"+familyID+"/messages", "removed-member", `{"body":"Must not be delivered"}`), 404)
}

func TestPermissionFreeThreadFilesDoNotGrantClinicalFileAuthority(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	sender := managedLockActor(t, a, "sender", map[string]int{})
	created := fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat", "family-files", `{"title":"Family conversation","patientId":"child","guardianId":"guardian","memberIds":["sender"]}`)
	fileStatus(t, created, 200)
	thread := fileData(t, created)["id"].(string)
	upload := filePNG(t, a, sender, "pure-thread-file", map[string]string{"threadId": thread})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, sender, "GET", "/api/v1/staff/attachments/"+id, "", ""), 200)
	fileStatus(t, filePNG(t, a, sender, "non-chat-file", nil), 403)
	fileStatus(t, filePNG(t, a, sender, "mixed-chat-file", map[string]string{"threadId": thread, "recordId": "record"}), 403)
	record := fileJSON(t, a, doctor, "POST", "/api/v1/staff/records", "clinical-source", `{"patientId":"child","kind":"note","body":{"text":"Synthetic clinical note"}}`)
	fileStatus(t, record, 200)
	execFixture(t, a, "UPDATE attachments SET record_id=? WHERE id=?", fileData(t, record)["id"], id)
	fileStatus(t, fileJSON(t, a, sender, "GET", "/api/v1/staff/attachments/"+id, "", ""), 403)
	execFixture(t, a, "UPDATE attachments SET record_id=NULL WHERE id=?", id)
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	fileStatus(t, fileJSON(t, a, sender, "GET", "/api/v1/staff/attachments/"+id, "", ""), 404)
	fileStatus(t, filePNG(t, a, sender, "pure-thread-file", map[string]string{"threadId": thread}), 404)
}
