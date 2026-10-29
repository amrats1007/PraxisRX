package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestResultAttachmentRemovalBindsSourceAndReplays(t *testing.T) {
	for _, external := range []bool{false, true} {
		t.Run(map[bool]string{false: "ordered", true: "external"}[external], func(t *testing.T) {
			a, doctor, guardian := fileFixture(t)
			fields := map[string]string{"testOrderId": "order"}
			body := map[string]any{"patientId": "child", "testOrderId": "order"}
			if external {
				out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{"text":"original"}}`)
				fileStatus(t, out, 200)
				id := fileData(t, out)["id"].(string)
				fields = map[string]string{"externalResultId": id}
				body = map[string]any{"patientId": "child", "externalResultId": id}
			}
			uploaded := filePNG(t, a, doctor, "file", fields)
			fileStatus(t, uploaded, 200)
			id := fileData(t, uploaded)["id"].(string)
			siblingUpload := filePNG(t, a, doctor, "sibling-file", fields)
			fileStatus(t, siblingUpload, 200)
			sibling := fileData(t, siblingUpload)["id"].(string)
			path := "/api/v1/staff/attachments/" + id + "/remove"
			editor := fileActor(t, a, "editor", "staff", []string{"results.capture", "clinical.read", "attachments.upload"})
			fileStatus(t, fileJSON(t, a, editor, "POST", path, "denied", core.JSON(body)), 403)
			wrong := map[string]any{"patientId": "other", "testOrderId": "order"}
			fileStatus(t, fileJSON(t, a, doctor, "POST", path, "wrong", core.JSON(wrong)), 404)
			lockResource := map[string]any{"applicationId": "clinical", "resourceType": "test-order", "resourceId": "order", "version": 0, "closed": true}
			if external {
				lockResource = map[string]any{"applicationId": "results", "resourceType": "external-result", "resourceId": body["externalResultId"], "version": 0, "closed": true}
			}
			fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/data-access", "close-source", core.JSON(lockResource)), 200)
			fileStatus(t, fileJSON(t, a, doctor, "POST", path, "source-closed", core.JSON(body)), 423)
			lockResource["version"], lockResource["closed"] = 1, false
			fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/data-access", "open-source", core.JSON(lockResource)), 200)
			fileLock := map[string]any{"applicationId": "attachments", "resourceType": "attachment", "resourceId": id, "version": 0, "closed": true}
			fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/data-access", "close-file", core.JSON(fileLock)), 200)
			fileStatus(t, fileJSON(t, a, doctor, "POST", path, "file-closed", core.JSON(body)), 423)
			fileLock["version"], fileLock["closed"] = 1, false
			fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/data-access", "open-file", core.JSON(fileLock)), 200)
			fileStatus(t, fileJSON(t, a, doctor, "POST", path, "remove", core.JSON(body)), 200)
			fileStatus(t, fileJSON(t, a, doctor, "POST", path, "remove", core.JSON(body)), 200)
			fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
			fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+sibling, "", ""), 200)
			var n int
			if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM attachments WHERE id=?", id).Scan(&n); err != nil || n != 0 {
				t.Fatalf("remaining=%d err=%v", n, err)
			}
			if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM records WHERE body LIKE ?", "%"+id+"%").Scan(&n); err != nil || n != 0 {
				t.Fatalf("dangling result references=%d err=%v", n, err)
			}
			listed := fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments?patientId=child", "", "")
			fileStatus(t, listed, 200)
			if strings.Contains(listed.Body.String(), id) {
				t.Fatal("removed attachment remains listed")
			}
		})
	}
}
