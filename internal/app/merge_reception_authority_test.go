package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestMergeReceptionActualHTTPRequiresReadAndMergeBeforeReplay(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('target','Same synthetic child',?)`, core.Now())
	for i, permissions := range [][]string{{"patients.read"}, {"patients.merge"}, {"patients.read", "patients.merge"}} {
		actor := fileActor(t, a, "merge-authority-"+string(rune('a'+i)), "staff", permissions)
		want := 403
		if i == 2 {
			want = 200
		}
		fileStatus(t, fileJSON(t, a, actor, "GET", "/api/v1/staff/patients/child/merge-preview?targetId=target", "", ""), want)
		if i < 2 {
			fileStatus(t, fileJSON(t, a, actor, "POST", "/api/v1/staff/patients/child/merge", "limited", `{"version":1,"targetId":"target","reason":"Synthetic duplicate","bindingResolutions":[]}`), 403)
		}
	}
	body := `{"version":1,"targetId":"target","reason":"Synthetic duplicate","bindingResolutions":[{"bindingId":"binding","action":"retain-source","reason":"Original proof"}]}`
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/patients/child/merge", "authority-merge", body), 200)
	execFixture(t, a, `UPDATE users SET permissions='["patients.merge"]' WHERE id='doctor'`)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/patients/child/merge", "authority-merge", body), 403)
}

func TestMergeRetainedSourceBindingNeverGrantsTargetRecord(t *testing.T) {
	a, doctor, parent := fileFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('target','Same synthetic child',?)`, core.Now())
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('target-record','target','note','{"text":"Target original source"}','signed','doctor',?)`, core.Now())
	body := `{"version":1,"targetId":"target","reason":"Synthetic duplicate","bindingResolutions":[{"bindingId":"binding","action":"retain-source","reason":"Original proof"}]}`
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/patients/child/merge", "guardian-scope-merge", body), 200)
	fileStatus(t, fileJSON(t, a, parent, "GET", "/api/v1/guardian/records?patientId=target", "", ""), 404)
	fileStatus(t, fileJSON(t, a, parent, "GET", "/api/v1/guardian/records/target-record", "", ""), 404)
	fileStatus(t, fileJSON(t, a, parent, "GET", "/api/v1/guardian/records?patientId=child", "", ""), 200)
}
