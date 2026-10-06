package clinic

import (
	"database/sql"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

type authorizationBarrierPayload struct{ ready, resume chan struct{} }

func (p authorizationBarrierPayload) MarshalJSON() ([]byte, error) {
	if p.ready != nil {
		close(p.ready)
		<-p.resume
	}
	return []byte(`{}`), nil
}

func TestGuardianCommandRechecksBindingAndMembershipAfterPrecheckBeforeReplay(t *testing.T) {
	for _, kind := range []string{"binding", "membership"} {
		t.Run(kind, func(t *testing.T) {
			h := setup(t)
			s := New(h.e)
			actor := core.Actor{ID: "g", Portal: "guardian"}
			action, resource := "refund.request", "payment"
			if _, err := h.db.Exec("INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('payment','p','cash',100,'s',?)", core.Now()); err != nil {
				t.Fatal(err)
			}
			if kind == "membership" {
				action, resource = "chat.message", "thread"
				if _, err := h.db.Exec("INSERT INTO chat_threads(id,title,guardian_id,patient_id,created_by,created_at) VALUES('thread','Chat','g','p','s',?)", core.Now()); err != nil {
					t.Fatal(err)
				}
				if _, err := h.db.Exec("INSERT INTO chat_members(thread_id,user_id) VALUES('thread','g')"); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := h.e.Command(t.Context(), actor, "cached", action, resource, authorizationBarrierPayload{}, func(*sql.Tx) (any, error) { return "cached private result", nil }); err != nil {
				t.Fatal(err)
			}
			ready, resume := make(chan struct{}), make(chan struct{})
			out := httptest.NewRecorder()
			r := httptest.NewRequest("POST", "/api/v1/guardian/test", nil)
			r.Header.Set("Idempotency-Key", "cached")
			r = r.WithContext(core.WithActor(r.Context(), actor))
			done := make(chan struct{})
			go func() {
				defer close(done)
				s.command(out, r, action, resource, authorizationBarrierPayload{ready, resume}, func(*sql.Tx) (any, error) { t.Error("cached callback executed"); return nil, nil })
			}()
			<-ready
			_, err := h.e.Command(t.Context(), core.Actor{ID: "s", Portal: "staff"}, "revoke", "access.revoke", resource, nil, func(tx *sql.Tx) (any, error) {
				var err error
				if kind == "binding" {
					_, err = tx.Exec("UPDATE bindings SET revoked_at=? WHERE id='b'", core.Now())
				} else {
					_, err = tx.Exec("DELETE FROM chat_members WHERE thread_id='thread' AND user_id='g'")
				}
				return true, err
			})
			if err != nil {
				t.Fatal(err)
			}
			close(resume)
			<-done
			if out.Code != 404 || strings.Contains(out.Body.String(), "cached private result") {
				t.Fatalf("%s revocation released cached response: %d %s", kind, out.Code, out.Body.String())
			}
		})
	}
}
