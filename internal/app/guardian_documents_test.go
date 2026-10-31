package app

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/documents"
)

func TestFixedGuardianDocumentsIgnoreHistoricalReductionsAndRetainVisibilityGuards(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	stamp := core.Now()
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('document-note','child','note','{"notes":"document-export-sentinel"}','saved','doctor',?)`, stamp)
	execFixture(t, a, `INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('document-template','Note',?,'published',1,?)`, core.JSON(documents.DefaultLayout()), stamp)
	printed := fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/document-note/print", "print-document", `{"templateId":"document-template","version":1}`)
	fileStatus(t, printed, 200)
	artifact := fileData(t, printed)["id"].(string)
	// A historical documents-only matrix must resolve to the complete family role.
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',7)")
	execFixture(t, a, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-documents',1)")
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records?patientId=child", "", ""), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/test-orders?patientId=child", "", ""), 200)
	listPath := "/api/v1/guardian/print-artifacts?patientId=child"
	filePath := "/api/v1/guardian/print-artifacts/" + artifact
	exportPath := "/api/v1/guardian/records/export?patientId=child&from=" + a.Engine.Now().AddDate(0, 0, -1).Format("2006-01-02") + "&to=" + a.Engine.Now().AddDate(0, 0, 1).Format("2006-01-02") + "&format=docx"
	listed := fileJSON(t, a, guardian, "GET", listPath, "", "")
	fileStatus(t, listed, 200)
	if !strings.Contains(listed.Body.String(), artifact) {
		t.Fatal("fixed guardian account cannot list issued documents")
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", filePath, "", ""), 200)
	exported := fileJSON(t, a, guardian, "GET", exportPath, "", "")
	fileStatus(t, exported, 200)
	if !strings.Contains(externalExportText(t, exported.Body.Bytes()), "document-export-sentinel") {
		t.Fatal("fixed guardian timeline export omitted its available record")
	}
	execFixture(t, a, "UPDATE records SET restricted=1 WHERE id='document-note'")
	fileStatus(t, fileJSON(t, a, guardian, "GET", filePath, "", ""), 404)
	exported = fileJSON(t, a, guardian, "GET", exportPath, "", "")
	fileStatus(t, exported, 200)
	if strings.Contains(externalExportText(t, exported.Body.Bytes()), "document-export-sentinel") {
		t.Fatal("fixed guardian export exposed a restricted record")
	}
	execFixture(t, a, "UPDATE records SET restricted=0 WHERE id='document-note'")
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", stamp)
	fileStatus(t, fileJSON(t, a, guardian, "GET", filePath, "", ""), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", exportPath, "", ""), 404)
	listed = fileJSON(t, a, guardian, "GET", listPath, "", "")
	fileStatus(t, listed, 200)
	if strings.Contains(listed.Body.String(), artifact) {
		t.Fatal("revoked binding still exposes an issued document")
	}
	execFixture(t, a, "UPDATE bindings SET revoked_at=NULL WHERE id='binding'")
	execFixture(t, a, "UPDATE system_role_grants SET level=0 WHERE role_id='guardian' AND application_id='guardian-documents'")
	for _, path := range []string{filePath, listPath, exportPath} {
		fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
	}
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/users/guardian/access", "disable-guardian", `{"active":false,"accessVersion":0}`), 200)
	for _, path := range []string{filePath, listPath, exportPath} {
		fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 401)
	}
}
