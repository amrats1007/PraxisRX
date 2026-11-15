package app

import (
	"context"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestReadOnlyEventVisibilityStaysInsideResource(t *testing.T) {
	a := &App{}
	for _, tc := range []struct {
		permission, action string
	}{
		{"results.read", "test.result"}, {"results.read", "external.capture"},
		{"payments.read", "payment.cash"}, {"refunds.read", "refund.request"},
		{"appointments.read", "appointment.book"}, {"visits.read", "visit.update"},
		{"settings.read", "settings.update"},
	} {
		actor := core.Actor{ID: "reader", Portal: "staff", Permissions: []string{tc.permission}}
		if !a.visibleEvent(context.Background(), actor, "other", tc.action, "resource") {
			t.Fatalf("%s cannot receive %s refresh", tc.permission, tc.action)
		}
		private, visible, err := a.projectEvent(context.Background(), actor, "other", Event{Action: "record.update", Resource: "private-record"})
		if err != nil || visible && private.Resource == "private-record" {
			t.Fatalf("%s acquired clinical record visibility", tc.permission)
		}
	}
	for _, permissions := range [][]string{{"stock.read"}, {"*"}} {
		actor := core.Actor{ID: "reader", Portal: "staff", Permissions: permissions}
		if _, visible, err := a.projectEvent(t.Context(), actor, actor.ID, Event{Action: "stock.receive", Resource: "retired-stock"}); err != nil || visible {
			t.Fatalf("retired stock event is visible to %v: %v %v", permissions, visible, err)
		}
	}
}

func TestRetiredTaskEventsAreNotPublishedEvenToTheirOriginalActor(t *testing.T) {
	a := &App{}
	for _, action := range []string{"task.book", "task.complete"} {
		for _, portal := range []string{"staff", "guardian"} {
			user := core.Actor{ID: "original-actor", Portal: portal, Permissions: []string{"*"}}
			if a.visibleEvent(t.Context(), user, user.ID, action, "historical-resource") {
				t.Fatal("retired event is still visible", action, portal)
			}
		}
	}
}

func TestResultsReadDownloadsOnlyResultScopedFilesAndCannotUpload(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	reader := fileActor(t, a, "results-reader", "staff", []string{"results.read"})
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "readonly-source", `{"patientId":"child","name":"Report","category":"lab","result":{"text":"Report result"}}`)
	fileStatus(t, out, 200)
	external := fileData(t, out)["id"].(string)
	out = filePNG(t, a, doctor, "readonly-result-file", map[string]string{"externalResultId": external})
	fileStatus(t, out, 200)
	resultFile := fileData(t, out)["id"].(string)
	out = filePNG(t, a, doctor, "readonly-private-file", map[string]string{"patientId": "child"})
	fileStatus(t, out, 200)
	privateFile := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/attachments/"+resultFile, "", ""), 200)
	fileStatus(t, fileJSON(t, a, reader, "GET", "/api/v1/staff/attachments/"+privateFile, "", ""), 403)
	out = fileJSON(t, a, reader, "GET", "/api/v1/staff/attachments?patientId=child", "", "")
	fileStatus(t, out, 200)
	if !strings.Contains(out.Body.String(), resultFile) || strings.Contains(out.Body.String(), privateFile) {
		t.Fatal("result reader file projection escaped result scope", out.Body.String())
	}
	fileStatus(t, filePNG(t, a, reader, "readonly-upload", map[string]string{"externalResultId": external}), 403)
}
