package operations

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

func registrationCall(t *testing.T, h *harness, method, path, body, key string, permissions ...string) (int, map[string]any) {
	t.Helper()
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}
func TestRegistrationEditRequiresWaitingVersionAndFinancialConsent(t *testing.T) {
	h := setup(t)
	ap := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	v := arrival(t, h, "p", ap, "arrive")
	id := v["id"].(string)
	body := `{"version":1,"visitType":"consult","priority":"urgent","source":"desk","notes":"updated","reason":"priority correction","priceAdjustmentMinor":2000}`
	for _, tc := range []struct {
		body  string
		perms []string
		want  int
		key   string
	}{
		{strings.Replace(body, `"version":1`, `"version":0`, 1), []string{"*"}, 409, "stale"},
		{body, []string{"queue.manage"}, 403, "no-finance"},
		{strings.Replace(body, `,"priceAdjustmentMinor":2000`, "", 1), []string{"*"}, 409, "no-consent"},
		{strings.Replace(body, `2000`, `1000`, 1), []string{"*"}, 409, "wrong-consent"},
		{body, []string{"queue.manage", "payments.record"}, 200, "edit"},
	} {
		code, out := registrationCall(t, h, "POST", "visits/"+id+"/registration", tc.body, tc.key, tc.perms...)
		if code != tc.want {
			t.Fatalf("%s want%d got%d %v", tc.key, tc.want, code, out)
		}
	}
	var original, total, count int
	if err := h.db.QueryRow(`SELECT (SELECT amount_minor FROM charges WHERE visit_id=? AND original_id IS NULL),SUM(amount_minor),COUNT(*) FROM charges WHERE visit_id=?`, id, id).Scan(&original, &total, &count); err != nil || original != 10000 || total != 12000 || count != 2 {
		t.Fatal(original, total, count, err)
	}
	var start, end string
	h.db.QueryRow(`SELECT start_at,end_at FROM appointments WHERE id=?`, ap).Scan(&start, &end)
	if start != "2026-10-06T10:00:00Z" || end != "2026-10-06T10:20:00Z" {
		t.Fatal(start, end)
	}
	h.post("visits/"+id+"/registration", body, "edit", 200)
	h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`)
	h.post("visits/"+id+"/registration", body, "edit", 403)
	h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`)
	h.db.Exec(`UPDATE visits SET status='in_room' WHERE id=?`, id)
	h.post("visits/"+id+"/registration", strings.Replace(body, `"version":1`, `"version":2`, 1), "after-entry", 409)
}
func TestCarryForwardOnlyPriorWaiting(t *testing.T) {
	for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		t.Run(status, func(t *testing.T) {
			h := setup(t)
			seedReceptionVisit(t, h, "old", "p", status, "2026-10-05T09:00:00Z", 1)
			seedReceptionVisit(t, h, "today", "q", "waiting", "2026-10-06T09:00:00Z", 2)
			seedConsultation(t, h, "old", 10000, false)
			want := 409
			if status == "waiting" {
				want = 200
			}
			h.post("visits/old/carry-forward", `{"version":1,"reason":"patient returned"}`, "carry", want)
			if want != 200 {
				return
			}
			var at, day string
			var order, n int
			h.db.QueryRow(`SELECT arrived_at,queue_order FROM visits WHERE id='old'`).Scan(&at, &order)
			h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id='old'`).Scan(&day)
			h.db.QueryRow(`SELECT COUNT(*) FROM charges WHERE visit_id='old'`).Scan(&n)
			if at != "2026-10-05T09:00:00Z" || day != "2026-10-06" || order != 3 || n != 1 {
				t.Fatal(at, day, order, n)
			}
			h.post("visits/old/carry-forward", `{"version":1,"reason":"patient returned"}`, "carry", 200)
			h.post("visits/old/carry-forward", `{"version":2,"reason":"again"}`, "same-day", 409)
		})
	}
}
func TestRegistrationEditSnapshotsRequirementsAndKeepsMeasurements(t *testing.T) {
	h := setup(t)
	ap := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	v := arrival(t, h, "p", ap, "arrive")
	id := v["id"].(string)
	h.db.Exec(`UPDATE visits SET observations='{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}' WHERE id=?`, id)
	h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes',json_insert(json_extract(value,'$.visitTypes'),'$[#]',json('{"id":"follow","nameAr":"متابعة","nameEn":"Follow","durationMinutes":20,"priceMinor":10000,"enabled":true,"requiredFields":["height"]}'))) WHERE key='schedule'`)
	out := h.post("visits/"+id+"/registration", `{"version":1,"visitType":"follow","priority":"normal","source":"desk","notes":"","reason":"type corrected"}`, "change", 200)["data"].(map[string]any)
	if out["registration"].(map[string]any)["source"] != "desk" {
		t.Fatal(out)
	}
	var raw, obs string
	h.db.QueryRow(`SELECT requirements,observations FROM visits WHERE id=?`, id).Scan(&raw, &obs)
	if !strings.Contains(raw, "height") || !strings.Contains(obs, "weight") {
		t.Fatal(raw, obs)
	}
	var history string
	h.db.QueryRow(`SELECT body FROM registry_history WHERE patient_id='p' AND json_extract(body,'$.action')='visit_registration'`).Scan(&history)
	if !strings.Contains(history, `"requirements"`) || !strings.Contains(history, "chiefComplaint") {
		t.Fatal(history)
	}
	code, data := registrationCall(t, h, "GET", "reception/visits/"+id+"/preparation", "", "", "visits.intake")
	if code != 200 {
		t.Fatal(code, data)
	}
	intake := data["data"].(map[string]any)["intake"].(map[string]any)
	if intake["version"] != float64(2) {
		t.Fatal(intake)
	}
}
func TestRegistrationAndCarryForwardReplayRetainCurrentQueueAuthority(t *testing.T) {
	for _, action := range []string{"registration", "carry-forward"} {
		for _, restriction := range []string{"revoked", "restricted", "disabled", "guardian"} {
			t.Run(action+"/"+restriction, func(t *testing.T) {
				h := setup(t)
				seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-05T08:00:00Z", 1)
				body := `{"version":1,"reason":"resume"}`
				if action == "registration" {
					body = `{"version":1,"visitType":"consult","priority":"normal","source":"desk","notes":"updated","reason":"metadata"}`
				}
				h.post("visits/v/"+action, body, "command", 200)
				updates := map[string]string{"revoked": `permissions='["queue.read"]'`, "restricted": `must_change=1`, "disabled": `active=0`, "guardian": `portal='guardian'`}
				if _, err := h.db.Exec(`UPDATE users SET ` + updates[restriction] + ` WHERE id='s'`); err != nil {
					t.Fatal(err)
				}
				h.post("visits/v/"+action, body, "command", 403)
				h.post("visits/v/"+action, body, "fresh", 403)
			})
		}
	}
}
func TestRegistrationNegativeDifferenceUsesSignedAdjustment(t *testing.T) {
	h := setup(t)
	ap := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	v := arrival(t, h, "p", ap, "arrive")
	id := v["id"].(string)
	up := `{"version":1,"visitType":"consult","priority":"urgent","source":"desk","notes":"","reason":"urgent","priceAdjustmentMinor":2000}`
	h.post("visits/"+id+"/registration", up, "urgent", 200)
	down := `{"version":2,"visitType":"consult","priority":"normal","source":"desk","notes":"","reason":"normal","priceAdjustmentMinor":-2000}`
	h.post("visits/"+id+"/registration", down, "normal", 200)
	var originals, adjustments, total int
	h.db.QueryRow(`SELECT SUM(original_id IS NULL),SUM(original_id IS NOT NULL),SUM(amount_minor) FROM charges WHERE visit_id=?`, id).Scan(&originals, &adjustments, &total)
	if originals != 1 || adjustments != 2 || total != 10000 {
		t.Fatal(originals, adjustments, total)
	}
}
func TestPreparationProjectsOnlyAuthorizedMeasurementDefinitions(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T09:00:00Z", 1)
	seedConsultation(t, h, "v", 10000, false)
	_, err := h.db.Exec(`UPDATE settings SET value='{"fields":[{"key":"weight","nameAr":"الوزن","nameEn":"Weight","unit":"kg","required":true,"secret":"do not project"},{"key":"custom","nameAr":"مخصص","nameEn":"Custom","unit":"units","required":false}],"private":"hidden"}' WHERE key='vitals'`)
	if err != nil {
		t.Fatal(err)
	}
	for _, permission := range []string{"visits.intake", "clinical.read", "queue.read", "clinical.write", "payments.record"} {
		code, out := registrationCall(t, h, "GET", "reception/visits/v/preparation", "", "", permission)
		if code != 200 {
			t.Fatal(permission, code, out)
		}
		data := out["data"].(map[string]any)
		if permission == "visits.intake" || permission == "clinical.read" {
			intake := data["intake"].(map[string]any)
			defs, ok := intake["fields"].([]any)
			if !ok || len(defs) != 2 {
				t.Fatalf("missing configured fields: %v", intake)
			}
			field := defs[0].(map[string]any)
			if field["unit"] != "kg" || field["nameEn"] != "Weight" || field["secret"] != nil {
				t.Fatal(field)
			}
		} else if data["intake"] != nil {
			t.Fatal(permission, data)
		}
	}
	h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`)
	code, out := registrationCall(t, h, "GET", "reception/visits/v/preparation", "", "", "visits.intake", "queue.read")
	if code != 200 || out["data"].(map[string]any)["intake"] != nil {
		t.Fatal(code, out)
	}
}
