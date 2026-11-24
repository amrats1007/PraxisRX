package operations

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Guardians see only children the clinic linked in person; there are no
// guardian-submitted addition requests in the response.
func TestGuardianChildContextListsOnlyLinkedChildren(t *testing.T) {
	h := setup(t)
	for _, childrenEnabled := range []bool{false, true} {
		t.Run(map[bool]string{false: "records context", true: "children enabled"}[childrenEnabled], func(t *testing.T) {
			levels := map[string]int{"guardian-records": 1}
			if childrenEnabled {
				levels["guardian-children"] = 1
			}
			r := httptest.NewRequest("GET", "/api/v1/guardian/children?limit=1", nil)
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "g", Portal: "guardian", ApplicationLevels: levels}))
			out := httptest.NewRecorder()
			h.mux.ServeHTTP(out, r)
			if out.Code != 200 {
				t.Fatalf("children context %d: %s", out.Code, out.Body.String())
			}
			var response struct {
				Data map[string]any `json:"data"`
			}
			if err := json.Unmarshal(out.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			patients, _ := response.Data["patients"].([]any)
			if len(patients) != 1 || patients[0].(map[string]any)["id"] != "p" {
				t.Fatalf("bound child context missing: %s", out.Body.String())
			}
			if _, ok := response.Data["requests"]; ok {
				t.Fatalf("addition requests are gone: %s", out.Body.String())
			}
		})
	}
}
