package app

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestResultContentRequired(t *testing.T) {
	for i, result := range []string{`{}`, `{"text":""}`, `{"text":"  \n "}`, `{"items":[null,{}," "]}`} {
		t.Run(fmt.Sprint(i), func(t *testing.T) {
			a, doctor, _ := fileFixture(t)
			fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/result", "empty-order", `{"version":1,"result":`+result+`}`), 400)
			fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "empty-external", `{"patientId":"child","name":"CBC","category":"lab","result":`+result+`}`), 400)
			var n int
			a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM records WHERE kind IN ('test_result','external_test_result')`).Scan(&n)
			if n != 0 {
				t.Fatal("empty result was persisted", n)
			}
		})
	}
}

func TestExternalAttachmentOnlyCaptureAndLastReportGuard(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	upload := filePNG(t, a, doctor, "unlinked-report", nil)
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "document-result", core.JSON(map[string]any{"patientId": "child", "name": "CBC", "category": "lab", "result": map[string]any{"text": ""}, "attachmentIds": []string{id}}))
	fileStatus(t, out, 200)
	external := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/attachments/"+id+"/remove", "remove-last", core.JSON(map[string]any{"patientId": "child", "externalResultId": external})), 400)
	corrected := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+external+"/correct", "correct-report-only", `{"version":1,"result":{"text":" "}}`)
	fileStatus(t, corrected, 200)
	data := fileData(t, corrected)
	if len(data["attachmentIds"].([]any)) != 1 {
		t.Fatal("correction lost its report", data)
	}
	current := data["id"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/attachments/"+id+"/remove", "remove-inherited-last", core.JSON(map[string]any{"patientId": "child", "externalResultId": current})), 400)
	if current != external {
		t.Fatal("correction did not overwrite the saved result", current, external)
	}
	withText := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+current+"/correct", "add-text", `{"version":2,"result":{"text":"Normal"}}`)
	fileStatus(t, withText, 200)
	current = fileData(t, withText)["id"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/attachments/"+id+"/remove", "remove-inherited-with-text", core.JSON(map[string]any{"patientId": "child", "externalResultId": current})), 200)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "reuse-report", core.JSON(map[string]any{"patientId": "child", "name": "CBC", "category": "lab", "result": map[string]any{}, "attachmentIds": []string{id}})), 400)
}
