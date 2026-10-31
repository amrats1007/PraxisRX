package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func familyCall(h *harness, method, path, body, key string, permissions []string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	return w
}
func familySetup(t *testing.T) *harness {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	return h
}
func TestFamilyRecipientsReturnOnlyVerifiedOriginalBindings(t *testing.T) {
	h := familySetup(t)
	for _, q := range []string{`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('target','Reference',NULL,'2026-10-06T08:00:00Z'),('sibling','Sibling',NULL,'2026-10-06T08:00:00Z')`, `UPDATE patients SET canonical_id='target' WHERE id='p'`, `INSERT INTO users(id,portal,username,name,password_hash,identity,phone,created_at) VALUES('other','guardian','SECRET-USERNAME','Other parent','x','SECRET-IDENTITY','01012345678','2026-10-06T08:00:00Z'),('unverified','guardian','unverified','Not verified','x','','','2026-10-06T08:00:00Z')`, `INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('target-binding','other','target','parent','s','2026-10-06T08:00:00Z','checked'),('sibling-binding','g','sibling','parent','s','2026-10-06T08:00:00Z','checked'),('not-verified','unverified','p','parent','s','','pending')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	w := familyCall(h, "GET", "chat/recipients?patientId=p", "", "", []string{"chat.use", "patients.read"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, hidden := range []string{"SECRET-USERNAME", "SECRET-IDENTITY", "Other parent", "Not verified", "01012345678", "sibling", "permissions", "guardianId"} {
		if strings.Contains(w.Body.String(), hidden) {
			t.Fatal(hidden, w.Body.String())
		}
	}
	if !strings.Contains(w.Body.String(), `"patientId":"p"`) || !strings.Contains(w.Body.String(), `"relationship":"parent"`) {
		t.Fatal(w.Body.String())
	}
	w = familyCall(h, "GET", "chat/recipients?patientId=p", "", "", []string{"chat.use"})
	if w.Code != 403 {
		t.Fatal("no membership/no registry", w.Code, w.Body.String())
	}
	thread := h.create("chat", `{"title":"Original family","patientId":"p","guardianId":"g"}`, "original-thread")
	_ = thread
	w = familyCall(h, "GET", "chat/recipients?patientId=p", "", "", []string{"chat.use"})
	if w.Code != 200 {
		t.Fatal("existing exact membership", w.Code, w.Body.String())
	}
	w = familyCall(h, "GET", "chat/recipients?patientId=target", "", "", []string{"chat.use"})
	if w.Code != 403 {
		t.Fatal("alias expanded membership", w.Code, w.Body.String())
	}
}
func TestFamilyMessageRechecksMembershipBeforeReplay(t *testing.T) {
	for _, change := range []string{"membership", "binding", "unverified", "permission", "retarget"} {
		t.Run(change, func(t *testing.T) {
			h := familySetup(t)
			thread := h.create("chat", `{"title":"Parent discussion","patientId":"p","guardianId":"g"}`, "thread")
			path := "chat/" + thread + "/messages"
			body := `{"body":"Appointment reminder, reviewed explicitly"}`
			w := familyCall(h, "POST", path, body, "send", []string{"chat.create"})
			if w.Code != 200 {
				t.Fatal(w.Code, w.Body.String())
			}
			want := 404
			switch change {
			case "membership":
				h.db.Exec(`DELETE FROM chat_members WHERE thread_id=? AND user_id='s'`, thread)
			case "binding":
				h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'`)
			case "unverified":
				h.db.Exec(`UPDATE bindings SET verified_at='' WHERE id='b'`)
			case "permission":
				h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`)
				want = 200 // Basic messaging does not depend on a stored role grant.
			case "retarget":
				h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('new-child','Different child','2026-10-06T08:00:00Z')`)
				h.db.Exec(`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('new-b','g','new-child','parent','s','2026-10-06T08:00:00Z','checked')`)
				h.db.Exec(`UPDATE chat_threads SET patient_id='new-child' WHERE id=?`, thread)
				want = 409
			}
			w = familyCall(h, "POST", path, body, "send", []string{"chat.create"})
			if w.Code != want {
				t.Fatal("stale cached send", change, w.Code, w.Body.String())
			}
			var n int
			h.db.QueryRow(`SELECT count(*) FROM messages`).Scan(&n)
			if n != 1 {
				t.Fatal("duplicate messages", n)
			}
		})
	}
}
