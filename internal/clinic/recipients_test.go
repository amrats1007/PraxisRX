package clinic

import (
	"testing"
)

func TestGuardianRecipientsRequireExactVerifiedBindingAndExposeOnlyNames(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE users SET permissions='["chat.use"]',phone='private phone' WHERE id='s'`)
	h.db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,active,created_at) VALUES('inactive','staff','private-user','Inactive','x','["chat.use"]',0,'2026-10-06T09:00:00Z'),('nochat','staff','private-other','No chat','x','["patients.read"]',1,'2026-10-06T09:00:00Z')`)
	code, out := h.call("guardian", "GET", "chat/recipients?patientId=p", "", "")
	if code != 200 || len(out["data"].([]any)) != 2 {
		t.Fatal(code, out)
	}
	want := map[string]string{"s": "Staff", "nochat": "No chat"}
	for _, row := range out["data"].([]any) {
		recipient := row.(map[string]any)
		id, _ := recipient["id"].(string)
		if len(recipient) != 2 || want[id] == "" || recipient["name"] != want[id] {
			t.Fatal("private roster data exposed", recipient)
		}
		delete(want, id)
	}
	code, _ = h.call("guardian", "GET", "chat/recipients?patientId=unrelated", "", "")
	if code != 404 {
		t.Fatal(code)
	}
	h.db.Exec(`UPDATE bindings SET verified_at='' WHERE id='b'`)
	code, _ = h.call("guardian", "GET", "chat/recipients?patientId=p", "", "")
	if code != 404 {
		t.Fatal("unverified roster access", code)
	}
	h.db.Exec(`UPDATE bindings SET verified_at='2026-10-06T08:00:00Z',revoked_at='2026-10-06T09:00:00Z' WHERE id='b'`)
	code, _ = h.call("guardian", "GET", "chat/recipients?patientId=p", "", "")
	if code != 404 {
		t.Fatal("revoked roster access", code)
	}
}
