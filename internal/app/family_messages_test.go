package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestFamilyThreadFilesAreServerScopedAndGuardianVerificationIsCurrent(t *testing.T) {
	a, doctor, parent := fileFixture(t)
	first := fileData(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat", "family-a", `{"title":"Original A","patientId":"child","guardianId":"guardian"}`))["id"].(string)
	second := fileData(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat", "family-b", `{"title":"Original B","patientId":"child","guardianId":"guardian"}`))["id"].(string)
	wa := filePNG(t, a, doctor, "family-file-a", map[string]string{"patientId": "child", "threadId": first})
	fileStatus(t, wa, 200)
	one := fileData(t, wa)["id"].(string)
	wb := filePNG(t, a, doctor, "family-file-b", map[string]string{"patientId": "child", "threadId": second})
	fileStatus(t, wb, 200)
	two := fileData(t, wb)["id"].(string)
	w := fileJSON(t, a, parent, "GET", "/api/v1/guardian/attachments?patientId=child&threadId="+first, "", "")
	fileStatus(t, w, 200)
	if !strings.Contains(w.Body.String(), one) || strings.Contains(w.Body.String(), two) {
		t.Fatal("foreign thread metadata", w.Body.String())
	}
	execFixture(t, a, `UPDATE bindings SET verified_at='' WHERE id='binding'`)
	fileStatus(t, fileJSON(t, a, parent, "GET", "/api/v1/guardian/attachments/"+one, "", ""), 404)
	event := Event{Action: "chat.message", Resource: first, CreatedAt: core.Now()}
	if visible := a.visibleEvent(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, "doctor", event.Action, event.Resource); visible {
		t.Fatal("unverified family saw chat event")
	}
}

func TestFamilyMessagingStaffCannotTurnSendIntoClinicalWrite(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	sender := fileActor(t, a, "family-sender", "staff", []string{"chat.create", "clinical.read"})
	thread := fileData(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat", "limited-family", `{"title":"Original family","patientId":"child","guardianId":"guardian","memberIds":["family-sender"]}`))["id"].(string)
	w := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat/"+thread+"/messages", "limited-send", `{"body":"Synthetic appointment reminder"}`)
	fileStatus(t, w, 200)
	message := fileData(t, w)["id"].(string)
	replay := fileJSON(t, a, sender, "POST", "/api/v1/staff/chat/"+thread+"/messages", "limited-send", `{"body":"Synthetic appointment reminder"}`)
	fileStatus(t, replay, 200)
	if fileData(t, replay)["id"] != message {
		t.Fatal("same message command changed receipt", replay.Body.String())
	}
	var messageCount int
	if err := a.Engine.DB.QueryRow("SELECT count(*) FROM messages WHERE thread_id=?", thread).Scan(&messageCount); err != nil || messageCount != 1 {
		t.Fatal("same command duplicated message", messageCount, err)
	}

	fileStatus(t, fileJSON(t, a, sender, "POST", "/api/v1/staff/chat/"+thread+"/save-clinical", "limited-save", core.JSON(map[string]any{"messageId": message, "kind": "note"})), 403)
	var n int
	a.Engine.DB.QueryRow("SELECT count(*) FROM records").Scan(&n)
	if n != 0 {
		t.Fatal("send created clinical record", n)
	}
}
