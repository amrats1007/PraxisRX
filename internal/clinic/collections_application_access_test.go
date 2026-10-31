package clinic

import (
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestCollectionsReadAndExportUseTheirCurrentIndependentOwner(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["patients.read"]' WHERE id='s';
	 INSERT INTO account_application_access(user_id,version) VALUES('s',1);
	 INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('s','report-finance',1),('s','report-visits',0),('s','report-queue',0),('s','report-clinical',0),('s','report-stock',0)`); err != nil {
		t.Fatal(err)
	}
	load := func() core.Actor {
		t.Helper()
		actor := core.Actor{ID: "s", Portal: "staff"}
		if err := core.ApplyApplicationAccess(t.Context(), h.db, &actor); err != nil {
			t.Fatal(err)
		}
		return actor
	}
	read := func(actor core.Actor, suffix string, want int) {
		t.Helper()
		request := httptest.NewRequest("GET", "/api/v1/staff/reports/collections"+suffix+"?from=2026-10-06&to=2026-10-06", nil)
		request = request.WithContext(core.WithActor(request.Context(), actor))
		response := httptest.NewRecorder()
		h.mux.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("collections%s returned %d, want %d", suffix, response.Code, want)
		}
	}
	snapshot := load()
	for _, suffix := range []string{"", "/export"} {
		// The resolved owner is sufficient even when the user's old flat grant
		// list lacks reports.read and all sibling reports are explicitly denied.
		read(snapshot, suffix, 200)
	}
	if _, err := h.db.Exec(`UPDATE account_application_overrides SET level=CASE WHEN application_id='report-finance' THEN 0 ELSE 1 END WHERE user_id='s'`); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"", "/export"} {
		read(load(), suffix, 403)
		// A role change between admission and the read snapshot must not borrow
		// another report's reports.read grant or retain revoked finance access.
		read(snapshot, suffix, 403)
	}
}
