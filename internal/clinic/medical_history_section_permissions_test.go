package clinic

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func historySectionActorCall(t *testing.T, h *harness, actor core.Actor, method, path, body, key string) (int, map[string]any) {
	t.Helper()
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r = r.WithContext(core.WithActor(r.Context(), actor))
	r.Header.Set("Idempotency-Key", key)
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return w.Code, out
}

// A partial snapshot's untouched sections are new clinical content. Requiring
// edit authority for every source-linked POST prevents a create-only clinician
// from completing that content after the first section creates the snapshot.
func TestIndependentHistorySectionsCreateOnlyCompletesUntouchedSections(t *testing.T) {
	for _, managed := range []bool{false, true} {
		name := "legacy-create-grant"
		if managed {
			name = "managed-clinical-level-2"
		}
		t.Run(name, func(t *testing.T) {
			h := setup(t)
			configureRequiredHistorySections(t, h)
			legacy := h.create("clinical-profiles", `{"patientId":"p","visitId":"v","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historyAnswers":{"birthHistory":"Legacy history"}}}`, "legacy-complete-source")
			if _, err := h.db.Exec(`UPDATE records SET body=json_remove(body,'$.profile.historySections') WHERE id=?`, legacy); err != nil {
				t.Fatal(err)
			}
			actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"clinical.create"}}
			if _, err := h.db.Exec(`UPDATE users SET permissions='["clinical.create"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			if managed {
				if _, err := h.db.Exec(`INSERT INTO account_application_access(user_id,role_id,version) VALUES('s',NULL,1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('s','clinical',2); UPDATE users SET permissions='[]' WHERE id='s'`); err != nil {
					t.Fatal(err)
				}
				if err := core.ApplyApplicationAccess(context.Background(), h.db, &actor); err != nil {
					t.Fatal(err)
				}
			}
			call := func(body, key string, expected int) map[string]any {
				t.Helper()
				code, out := historySectionActorCall(t, h, actor, "POST", "clinical-profiles", body, key)
				if code != expected {
					t.Fatalf("%s: status %d want %d: %v", key, code, expected, out)
				}
				if expected != 200 {
					return nil
				}
				return out["data"].(map[string]any)
			}
			firstBody := `{"patientId":"p","visitId":"v","section":"allergies","profile":{"allergyAssessment":"none","allergies":[],"historySettingsVersion":3}}`
			first := call(firstBody, "create-allergy", 200)["id"].(string)
			if replay := call(firstBody, "create-allergy", 200)["id"]; replay != first {
				t.Fatal("first section replay changed its saved record", replay, first)
			}
			call(`{"patientId":"p","visitId":"v","sourceId":"`+first+`","version":1,"section":"invented","profile":{"historySections":{"invented":false}}}`, "invalid-section-cannot-create", 403)
			call(`{"patientId":"p","visitId":"v","sourceId":"`+first+`","version":1,"profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historyAnswers":{"birthHistory":"Full edit"},"historySections":{"allergies":false,"chronic_conditions":false,"history":false}}}`, "full-profile-still-requires-edit", 403)
			second := call(`{"patientId":"p","visitId":"v","sourceId":"`+first+`","version":1,"section":"chronic_conditions","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Unsaved sibling"}],"conditionAssessment":"none","chronicConditions":[],"historySettingsVersion":3,"historySections":{"allergies":false,"chronic_conditions":false,"history":true}}}`, "create-condition", 200)["id"].(string)
			call(`{"patientId":"p","visitId":"v","sourceId":"`+second+`","version":99,"section":"history","profile":{"historyAnswers":{"birthHistory":"Stale history"},"historySettingsVersion":3}}`, "stale-untouched-history", 409)
			third := call(`{"patientId":"p","visitId":"v","sourceId":"`+second+`","version":1,"section":"history","profile":{"historyAnswers":{"birthHistory":"Term birth"},"historySettingsVersion":3,"historySections":{"allergies":false,"chronic_conditions":false,"history":false}}}`, "create-history", 200)["id"].(string)
			body, _ := readHistorySectionRecord(t, h, third)
			profile := body["profile"].(map[string]any)
			if profile["allergyAssessment"] != "none" || profile["conditionAssessment"] != "none" || profile["birthHistory"] != "Term birth" || core.JSON(profile["historySections"]) != `{"allergies":true,"chronic_conditions":true,"history":true}` {
				t.Fatal("create-only flow lost sections or trusted sibling claims", profile)
			}
			for _, key := range []string{"create-allergy", "create-condition", "create-history"} {
				var level int
				if err := h.db.QueryRow(`SELECT json_extract(levels,'$.clinical') FROM command_access WHERE actor_id='s' AND command_key=?`, key).Scan(&level); err != nil || level != 2 {
					t.Fatal("section completion did not record create application authority", key, level, err)
				}
			}
			for _, section := range []string{"allergies", "chronic_conditions", "history"} {
				call(`{"patientId":"p","visitId":"v","sourceId":"`+third+`","version":1,"section":"`+section+`","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historyAnswers":{"birthHistory":"Forged edit"},"historySections":{"allergies":false,"chronic_conditions":false,"history":false}}}`, "completed-"+section+"-cannot-create", 403)
			}
			call(`{"patientId":"p","visitId":"v","sourceId":"`+legacy+`","version":1,"section":"history","profile":{"historyAnswers":{"birthHistory":"Forged edit"},"historySections":{"history":false}}}`, "legacy-flags-cannot-create", 403)
			code, out := historySectionActorCall(t, h, actor, "PUT", "records/"+third, `{"version":1,"body":{"historySection":"history","profile":{"historyAnswers":{"birthHistory":"PUT edit"}}}}`, "create-only-cannot-put")
			if code != 403 {
				t.Fatal("create-only authority allowed a record edit", code, out)
			}
		})
	}
}
