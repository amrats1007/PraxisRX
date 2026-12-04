package app

import (
	"net/http"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianLinkRequiresCurrentPossessionProof(t *testing.T) {
	a, staff, guardian := fileFixture(t)
	execFixture(t, a, `UPDATE users SET identity='١٢٣٤-٥٦' WHERE id='guardian'`)
	execFixture(t, a, `INSERT INTO guardian_pending_registrations(guardian_id) VALUES('guardian')`)
	execFixture(t, a, `INSERT INTO patients(id,name,dob,created_at) VALUES('second-child','Second Child','2020-01-01',?)`, core.Now())
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('attended','second-child','consult','normal',?,?,1,'[]',?)`, core.Now(), core.Now(), core.Now())
	body := map[string]any{"guardianId": "guardian", "patientId": "second-child", "visitId": "attended", "relationship": "parent", "inPerson": true}
	bind := func(key string, status int) {
		t.Helper()
		fileStatus(t, fileJSON(t, a, staff, http.MethodPost, "/api/v1/staff/bindings", key, core.JSON(body)), status)
	}
	bind("no-code", 400)
	const path = "/api/v1/guardian/auth/link-code"
	issued := fileJSON(t, a, guardian, http.MethodPost, path, "", "")
	fileStatus(t, issued, 200)
	body["linkCode"] = fileData(t, issued)["code"]
	other := fileActor(t, a, "second-guardian", "guardian", nil)
	for _, kind := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, `INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('second-guardian',?,?)`, kind, core.Now())
	}
	otherCode := fileJSON(t, a, other, http.MethodPost, path, "", "")
	fileStatus(t, otherCode, 200)
	body["linkCode"] = fileData(t, otherCode)["code"]
	bind("different-guardian", 400)
	body["linkCode"] = fileData(t, issued)["code"]
	execFixture(t, a, `UPDATE guardian_link_codes SET expires_at=? WHERE guardian_id='guardian'`, time.Now().Add(-time.Minute).Unix())
	bind("expired", 400)
	issued = fileJSON(t, a, guardian, http.MethodPost, path, "", "")
	fileStatus(t, issued, 200)
	body["linkCode"] = fileData(t, issued)["code"]
	execFixture(t, a, `UPDATE users SET identity='123456' WHERE id='second-guardian'`)
	bind("identity-already-verified", 409)
	execFixture(t, a, `UPDATE users SET identity='234567' WHERE id='second-guardian'`)
	bind("complete-link", 200)
	bind("complete-link", 200)
	var proofCount, pendingCount int
	if err := a.Engine.DB.QueryRow(`SELECT (SELECT COUNT(*) FROM guardian_link_codes WHERE guardian_id='guardian'),(SELECT COUNT(*) FROM guardian_pending_registrations)`).Scan(&proofCount, &pendingCount); err != nil || proofCount != 0 || pendingCount != 0 {
		t.Fatalf("binding must consume the proof and verify the claim: %d %d (%v)", proofCount, pendingCount, err)
	}
}
