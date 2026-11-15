package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestRecoveryExternalLinkedVersionUsesActualSessionAuthorityAndOriginalAnchor(t *testing.T) {
	a, _, _ := fileFixture(t)
	capture := fileActor(t, a, "recovery-capture", "staff", []string{"results.create"})
	out := fileJSON(t, a, capture, "POST", "/api/v1/staff/external-results", "recovery-create", `{"patientId":"child","name":"CBC","category":"lab","result":{"text":"Report result"}}`)
	fileStatus(t, out, 200)
	id := fileData(t, out)["id"].(string)
	if _, err := a.Engine.DB.Exec(`INSERT INTO patients(id,name,created_at) VALUES('root','Reference','now');UPDATE patients SET canonical_id='root' WHERE id='child'`); err != nil {
		t.Fatal(err)
	}
	sign := fileActor(t, a, "recovery-sign", "staff", []string{"results.read"})
	var before, after int
	a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&before)
	out = fileJSON(t, a, sign, "GET", "/api/v1/staff/external-results/"+id, "", "")
	fileStatus(t, out, 200)
	data := fileData(t, out)
	if data["patientId"] != "child" || data["recordVersion"] != float64(1) {
		t.Fatal(data)
	}
	fileStatus(t, fileJSON(t, a, sign, "GET", "/api/v1/staff/records/"+data["recordId"].(string), "", ""), 403)
	a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM commands`).Scan(&after)
	if before != after {
		t.Fatal("GET wrote command", before, after)
	}
	if _, err := a.Engine.DB.Exec(`UPDATE users SET permissions='[]' WHERE username='recovery-sign'`); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, sign, "GET", "/api/v1/staff/external-results/"+id, "", ""), 403)
	if _, err := a.Engine.DB.Exec(`UPDATE users SET permissions=?,must_change=1 WHERE username='recovery-sign'`, core.JSON([]string{"results.read"})); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, sign, "GET", "/api/v1/staff/external-results/"+id, "", ""), 403)
}
