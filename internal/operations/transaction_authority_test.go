package operations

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

func TestGuardianOperationRechecksBindingAfterPrecheckBeforeReplay(t *testing.T) {
	h := setup(t)
	s := New(h.e)
	actor := core.Actor{ID: "g", Portal: "guardian"}
	if _, err := h.e.DB.Exec("INSERT OR IGNORE INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('race-binding','g','p','parent','s',?,'verified')", core.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := h.e.Command(t.Context(), actor, "cached", "appointment.book", "p", authorizationBarrierPayload{}, func(*sql.Tx) (any, error) { return "cached appointment", nil }); err != nil {
		t.Fatal(err)
	}
	ready, resume := make(chan struct{}), make(chan struct{})
	out := httptest.NewRecorder()
	r := httptest.NewRequest("POST", "/api/v1/guardian/appointments", nil)
	r.Header.Set("Idempotency-Key", "cached")
	r = r.WithContext(core.WithActor(r.Context(), actor))
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.command(out, r, "appointment.book", "p", authorizationBarrierPayload{ready, resume}, func(*sql.Tx) (any, error) { t.Error("cached callback executed"); return nil, nil })
	}()
	<-ready
	_, err := h.e.Command(t.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"guardians.delete"}}, "revoke", "binding.revoke", "p", nil, func(tx *sql.Tx) (any, error) {
		_, err := tx.Exec("UPDATE bindings SET revoked_at=? WHERE guardian_id='g' AND patient_id='p'", core.Now())
		return true, err
	})
	if err != nil {
		t.Fatal(err)
	}
	close(resume)
	<-done
	if out.Code != 404 || strings.Contains(out.Body.String(), "cached appointment") {
		t.Fatalf("revoked binding released cached response: %d %s", out.Code, out.Body.String())
	}
}
