package operations

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"net/http/httptest"
	"strings"
	"testing"
)

var protectedVisitFields = []string{"chiefComplaint", "observations", "observationHistory", "requirements"}

const protectedArrivalIntake = `"chiefComplaint":"private complaint","observations":{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}`

func receptionMutationAs(t *testing.T, h *harness, path, body, key string, permissions ...string) (int, map[string]any) {
	t.Helper()
	r := httptest.NewRequest("POST", "/api/v1/staff/"+path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return w.Code, out
}
func receptionMutationFixture(t *testing.T, action string, includeArrivalIntake bool) (*harness, string, string) {
	t.Helper()
	h := setup(t)
	if action == "arrive" {
		id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
		body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q`, id)
		if includeArrivalIntake {
			body += "," + protectedArrivalIntake
		}
		return h, "visits", body + "}"
	}
	status := "waiting"
	if action == "room-exit" {
		status = "in_room"
	}
	seedReceptionVisit(t, h, "v", "p", status, "2026-10-06T08:00:00Z", 1)
	if _, err := h.db.Exec(`UPDATE visits SET observations='{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}',observation_history='[{"chiefComplaint":"older private complaint","observations":{}}]',requirements='["chiefComplaint","weight"]' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
	if action == "room-exit" {
		if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T08:30:00Z','s')`); err != nil {
			t.Fatal(err)
		}
	}
	if action == "room-entry" {
		seedConsultation(t, h, "v", 10000, true)
	}
	body := `{"version":1}`
	if action == "queue" {
		body = `{"version":1,"queueOrder":1,"reason":"same-position review"}`
	}
	if action == "cancel" {
		body = `{"version":1,"reason":"cancel attendance"}`
	}
	return h, "visits/v/" + action, body
}
func assertReceptionMutationProjected(t *testing.T, out map[string]any) {
	t.Helper()
	row, ok := out["data"].(map[string]any)
	if !ok {
		t.Fatal("missing visit result", out)
	}
	for _, field := range protectedVisitFields {
		if _, ok := row[field]; ok {
			t.Fatalf("protected field %s leaked in operational command response: %v", field, row)
		}
	}
	for _, field := range []string{"id", "version", "patientId", "status"} {
		if _, ok := row[field]; !ok {
			t.Fatalf("operational field %s removed: %v", field, row)
		}
	}
}
func TestReceptionMutationProjectionForQueueOnly(t *testing.T) {
	for _, action := range []string{"arrive", "queue", "cancel", "room-entry", "room-exit"} {
		t.Run(action, func(t *testing.T) {
			h, path, body := receptionMutationFixture(t, action, false)
			if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage","visits.create","visits.delete"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			code, out := receptionMutationAs(t, h, path, body, "operation", "queue.manage", "visits.create", "visits.delete")
			if code != 200 {
				t.Fatal(code, out)
			}
			assertReceptionMutationProjected(t, out)
			code, out = receptionMutationAs(t, h, path, body, "operation", "queue.manage", "visits.create", "visits.delete")
			if code != 200 {
				t.Fatal("queue-only replay", code, out)
			}
			assertReceptionMutationProjected(t, out)
		})
	}
}
func TestReceptionMutationReplayProjectionAfterClinicalPermissionReduction(t *testing.T) {
	for _, permission := range []string{"visits.intake", "clinical.read"} {
		for _, action := range []string{"arrive", "queue", "cancel", "room-entry", "room-exit"} {
			t.Run(permission+"/"+action, func(t *testing.T) {
				h, path, body := receptionMutationFixture(t, action, true)
				initialPermissions := core.UpgradePermissions([]string{"queue.manage", permission})
				if action == "arrive" && permission == "clinical.read" {
					initialPermissions = append(initialPermissions, "clinical.create")
				}
				if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(initialPermissions)); err != nil {
					t.Fatal(err)
				}
				code, out := receptionMutationAs(t, h, path, body, "clinical-operation", initialPermissions...)
				if code != 200 {
					t.Fatal(code, out)
				}
				row := out["data"].(map[string]any)
				for _, field := range protectedVisitFields {
					if _, ok := row[field]; !ok {
						t.Fatal("authorized projection lost", field, row)
					}
				}
				var savedBefore string
				if err := h.db.QueryRow(`SELECT response FROM commands WHERE command_key='clinical-operation' AND actor_id='s'`).Scan(&savedBefore); err != nil {
					t.Fatal(err)
				}
				if !strings.Contains(savedBefore, "private complaint") {
					t.Fatal("fixture not clinically populated", savedBefore)
				}
				if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage","visits.create","visits.delete"]' WHERE id='s'`); err != nil {
					t.Fatal(err)
				}
				code, out = receptionMutationAs(t, h, path, body, "clinical-operation", "queue.manage", "visits.create", "visits.delete")
				if action == "arrive" {
					if code != 403 {
						t.Fatal("revoked intake creation released cached receipt", code, out)
					}
				} else {
					if code != 200 {
						t.Fatal("confirmed operational replay rejected", code, out)
					}
					assertReceptionMutationProjected(t, out)
				}
				var savedAfter string
				if err := h.db.QueryRow(`SELECT response FROM commands WHERE command_key='clinical-operation' AND actor_id='s'`).Scan(&savedAfter); err != nil || savedBefore != savedAfter {
					t.Fatal("projection mutated saved command", savedAfter, err)
				}
				var outboxCount int
				if err := h.db.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action LIKE 'visit.%'`).Scan(&outboxCount); err != nil || outboxCount != 1 {
					t.Fatal("replay changed producer", outboxCount, err)
				}
			})
		}
	}
}
func TestReceptionQueueOnlyArrivalRejectsIntakeWrites(t *testing.T) {
	h, path, body := receptionMutationFixture(t, "arrive", true)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, out := receptionMutationAs(t, h, path, body, "unauthorized-intake", "queue.manage")
	var count int
	var complaint, observations string
	err := h.db.QueryRow(`SELECT COUNT(*),COALESCE(MAX(chief_complaint),''),COALESCE(MAX(observations),'') FROM visits`).Scan(&count, &complaint, &observations)
	if err != nil {
		t.Fatal(err)
	}
	if code != 403 {
		t.Fatalf("queue-only optional intake write accepted: status=%d visits=%d complaint=%q observations=%s response=%v", code, count, complaint, observations, out)
	}
	noAttendance(t, h)
}
func TestReceptionArrivalIntakeWritesRequireClaimedAndStoredRights(t *testing.T) {
	for _, queuePermission := range []string{"queue.manage", "visits.manage"} {
		for _, field := range []string{`"chiefComplaint":"private complaint"`, `"observations":{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}`} {
			for _, rights := range []string{"neither", "claimed only", "stored only", "read only"} {
				t.Run(queuePermission+"/"+field+"/"+rights, func(t *testing.T) {
					h, path, body := receptionMutationFixture(t, "arrive", false)
					body = strings.TrimSuffix(body, "}") + "," + field + "}"
					claimed, stored := []string{queuePermission, "visits.create"}, []string{queuePermission, "visits.create"}
					if rights == "claimed only" {
						claimed = append(claimed, "visits.intake.create")
					}
					if rights == "stored only" {
						stored = append(stored, "visits.intake.create")
					}
					if rights == "read only" {
						claimed = append(claimed, "clinical.read")
						stored = append(stored, "clinical.read")
					}
					if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(stored)); err != nil {
						t.Fatal(err)
					}
					code, out := receptionMutationAs(t, h, path, body, "denied-intake", claimed...)
					if code != 403 {
						t.Fatal("missing actual optional-intake authority accepted", code, out)
					}
					noAttendance(t, h)
					var commands, outbox int
					if err := h.db.QueryRow(`SELECT COUNT(*) FROM commands WHERE command_key='denied-intake'`).Scan(&commands); err != nil {
						t.Fatal(err)
					}
					if err := h.db.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='visit.arrive'`).Scan(&outbox); err != nil || commands != 0 || outbox != 0 {
						t.Fatal("denied write recorded", commands, outbox, err)
					}
				})
			}
		}
	}
}
func TestReceptionArrivalOptionalIntakeAuthorizedAndDeferred(t *testing.T) {
	for _, queuePermission := range []string{"queue.manage", "visits.manage"} {
		for _, writePermission := range []string{"visits.intake.create", "clinical.create", "deferred"} {
			t.Run(queuePermission+"/"+writePermission, func(t *testing.T) {
				permissions := []string{queuePermission, "visits.create"}
				includeIntake := writePermission != "deferred"
				if includeIntake {
					permissions = append(permissions, writePermission)
				}
				h, path, body := receptionMutationFixture(t, "arrive", includeIntake)
				if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(permissions)); err != nil {
					t.Fatal(err)
				}
				code, out := receptionMutationAs(t, h, path, body, "authorized-intake", permissions...)
				if code != 200 {
					t.Fatal(code, out)
				}
				var complaint, observations string
				if err := h.db.QueryRow(`SELECT chief_complaint,observations FROM visits`).Scan(&complaint, &observations); err != nil {
					t.Fatal(err)
				}
				if includeIntake {
					if complaint != "private complaint" || !strings.Contains(observations, `"weight"`) {
						t.Fatal("authorized intake lost", complaint, observations)
					}
				} else if complaint != "" || observations != "{}" {
					t.Fatal("deferred intake changed", complaint, observations)
				}
				if writePermission != "visits.intake.create" {
					assertReceptionMutationProjected(t, out)
				}
			})
		}
	}
}
