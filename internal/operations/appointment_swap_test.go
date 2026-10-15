package operations

import (
	"context"
	"fmt"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func seedSwapAppointments(t *testing.T, h *harness) {
	t.Helper()
	_, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES
('swap-source','p','2026-10-06T10:00:00Z','2026-10-06T10:30:00Z','consult','normal','phone','original source note',12345,'s','2026-10-05T09:00:00Z'),
('swap-target','q','2026-10-06T11:00:00Z','2026-10-06T11:20:00Z','consult','urgent','staff','original target note',6789,'s','2026-10-05T10:00:00Z'),
('swap-other','p','2026-10-06T12:00:00Z','2026-10-06T12:20:00Z','consult','normal','phone','untouched',4321,'s','2026-10-05T11:00:00Z')`)
	if err != nil {
		t.Fatal(err)
	}
}

func swapBody(version, targetVersion int) string {
	return fmt.Sprintf(`{"version":%d,"targetAppointmentId":"swap-target","targetVersion":%d,"day":"2026-10-06","reason":"Requested appointment time swap"}`, version, targetVersion)
}

func swapRows(t *testing.T, h *harness) []map[string]any {
	t.Helper()
	out, err := rows(context.Background(), h.db, `SELECT * FROM appointments ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestAppointmentSwapAtomicPreservesBookingsAndReplay(t *testing.T) {
	h := setup(t)
	seedSwapAppointments(t, h)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].durationMinutes',45,'$.visitTypes[0].priceMinor',99999)`); err != nil {
		t.Fatal(err)
	}
	before := swapRows(t, h)
	code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "swap")
	if code != 200 {
		t.Fatalf("atomic time swap expected 200, got %d: %v", code, out)
	}
	result := out["data"].(map[string]any)["appointments"].([]any)
	if len(result) != 2 || result[0].(map[string]any)["id"] != "swap-source" || result[1].(map[string]any)["id"] != "swap-target" {
		t.Fatal("response must identify both updated appointments", result)
	}
	for _, row := range before {
		switch row["id"] {
		case "swap-source":
			row["startAt"], row["endAt"], row["version"] = "2026-10-06T11:00:00Z", "2026-10-06T11:30:00Z", int64(2)
		case "swap-target":
			row["startAt"], row["endAt"], row["version"] = "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", int64(2)
		}
	}
	if got := swapRows(t, h); !reflect.DeepEqual(got, before) {
		t.Fatal("swap must preserve saved duration, quote and identity terms", got, before)
	}
	code, replay := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "swap")
	if code != 200 || !reflect.DeepEqual(replay, out) {
		t.Fatal("exact retry must return the confirmed pair once", code, replay, out)
	}
	for query, want := range map[string]int{
		`SELECT COUNT(*) FROM commands WHERE action='appointment.swap'`:                                1,
		`SELECT COUNT(*) FROM audit WHERE action='appointment.swap'`:                                   1,
		`SELECT COUNT(*) FROM outbox WHERE action='appointment.swap'`:                                  1,
		`SELECT COUNT(*) FROM outbox WHERE action='appointment.update' AND resource='swap-target'`:     1,
		`SELECT COUNT(*) FROM registry_history WHERE json_extract(body,'$.action')='appointment_swap'`: 2,
		`SELECT COUNT(*) FROM visits`:                                                                  0,
		`SELECT COUNT(*) FROM charges`:                                                                 0,
	} {
		var got int
		if err := h.db.QueryRow(query).Scan(&got); err != nil || got != want {
			t.Fatal(query, got, want, err)
		}
	}
	history, err := rows(context.Background(), h.db, `SELECT patient_id,body,actor_id FROM registry_history ORDER BY patient_id`)
	if err != nil || len(history) != 2 {
		t.Fatal(history, err)
	}
	for _, item := range history {
		body := item["body"].(map[string]any)
		old, updated := body["before"].(map[string]any), body["after"].(map[string]any)
		if item["actorId"] != "s" || old["patientId"] != item["patientId"] || updated["patientId"] != item["patientId"] || body["sourceAppointmentId"] != "swap-source" || body["targetAppointmentId"] != "swap-target" || body["day"] != "2026-10-06" || body["reason"] != "Requested appointment time swap" || old["startAt"] == updated["startAt"] || old["priceMinor"] != updated["priceMinor"] || updated["version"] != float64(2) {
			t.Fatal("history must retain each original identity and before/after terms", item)
		}
	}
	code, conflict := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(2, 2), "swap")
	if code != 409 || conflict["error"].(map[string]any)["code"] != "idempotency_conflict" {
		t.Fatal("changed payload must not reuse confirmed command", code, conflict)
	}
}

func swapState(t *testing.T, h *harness) string {
	t.Helper()
	state := map[string]any{}
	for _, table := range []string{"appointments", "visits", "charges", "payments", "payment_reports", "appointment_advances", "appointment_transfer_reports", "registry_history", "commands", "audit", "outbox"} {
		data, err := rows(context.Background(), h.db, "SELECT * FROM "+table+" ORDER BY 1")
		if err != nil {
			t.Fatal(table, err)
		}
		state[table] = data
	}
	return core.JSON(state)
}

func TestAppointmentSwapRejectsInvalidFinalScheduleWithoutWrites(t *testing.T) {
	for _, tc := range []struct {
		name, statement, field string
		value                  any
		status                 int
		code                   string
	}{
		{name: "stale source", field: "version", value: 0, status: 409, code: "conflict"},
		{name: "stale target", field: "targetVersion", value: 0, status: 409, code: "conflict"},
		{name: "missing target", field: "targetAppointmentId", value: "missing", status: 404, code: "not_found"},
		{name: "same source and target", field: "targetAppointmentId", value: "swap-source", status: 400, code: "invalid_input"},
		{name: "reason required", field: "reason", value: "  ", status: 400, code: "reason_required"},
		{name: "reason too long", field: "reason", value: strings.Repeat("x", 10001), status: 400, code: "invalid_input"},
		{name: "invalid day", field: "day", value: "bad", status: 400, code: "invalid_date"},
		{name: "wrong selected day", field: "day", value: "2026-10-07", status: 409, code: "appointment_day_mismatch"},
		{name: "different appointment days", statement: `UPDATE appointments SET start_at='2026-10-07T11:00:00Z',end_at='2026-10-07T11:20:00Z' WHERE id='swap-target'`, status: 409, code: "appointment_day_mismatch"},
		{name: "cancelled source", statement: `UPDATE appointments SET status='cancelled' WHERE id='swap-source'`, status: 409, code: "appointment_unavailable"},
		{name: "no show target", statement: `UPDATE appointments SET status='no_show' WHERE id='swap-target'`, status: 409, code: "appointment_unavailable"},
		{name: "arrived source", statement: `UPDATE appointments SET arrived_at='2026-10-06T09:30:00Z' WHERE id='swap-source'`, status: 409, code: "appointment_already_attended"},
		{name: "target has visit", statement: `INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('attended','q','swap-target','consult','urgent','2026-10-06T11:00:00Z','2026-10-06T09:00:00Z',1,'[]','now')`, status: 409, code: "appointment_already_attended"},
		{name: "past final time", statement: `UPDATE appointments SET start_at='2026-10-06T08:00:00Z',end_at='2026-10-06T08:30:00Z' WHERE id='swap-source'`, status: 400, code: "past_appointment"},
		{name: "off grid target", statement: `UPDATE appointments SET start_at='2026-10-06T11:02:00Z',end_at='2026-10-06T11:22:00Z' WHERE id='swap-target'`, status: 400, code: "slot_grid"},
		{name: "disabled type", statement: `UPDATE settings SET value=json_set(value,'$.visitTypes[0].enabled',json('false'))`, status: 400, code: "invalid_visit_type"},
		{name: "invalid duration", statement: `UPDATE appointments SET end_at=start_at WHERE id='swap-source'`, status: 400, code: "invalid_input"},
		{name: "closing hour", statement: `UPDATE appointments SET end_at='2026-10-06T12:00:00Z' WHERE id='swap-source'; UPDATE appointments SET start_at='2026-10-06T16:30:00Z',end_at='2026-10-06T16:50:00Z' WHERE id='swap-target'`, status: 409, code: "clinic_closed"},
		{name: "unaffected collision", statement: `UPDATE appointments SET end_at='2026-10-06T11:30:00Z' WHERE id='swap-source'`, status: 409, code: "slot_unavailable"},
		{name: "pair collision", statement: `UPDATE appointments SET end_at='2026-10-06T10:20:00Z' WHERE id='swap-source'; UPDATE appointments SET start_at='2026-10-06T10:30:00Z',end_at='2026-10-06T11:30:00Z' WHERE id='swap-target'`, status: 409, code: "slot_unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			seedSwapAppointments(t, h)
			if tc.statement != "" {
				if _, err := h.db.Exec(tc.statement); err != nil {
					t.Fatal(err)
				}
			}
			body := map[string]any{"version": 1, "targetAppointmentId": "swap-target", "targetVersion": 1, "day": "2026-10-06", "reason": "Requested time swap"}
			if tc.field != "" {
				body[tc.field] = tc.value
			}
			before := swapState(t, h)
			code, out := h.call("staff", "POST", "appointments/swap-source/swap", core.JSON(body), "invalid-swap")
			if code != tc.status || out["error"].(map[string]any)["code"] != tc.code {
				t.Fatal("wrong rejection", code, out, tc.status, tc.code)
			}
			if after := swapState(t, h); after != before {
				t.Fatal("rejected swap changed persisted state", before, after)
			}
		})
	}
}

func TestAppointmentSwapPreservesGuardianIdentityAndFinancialLinksAtFullQuota(t *testing.T) {
	h := setup(t)
	seedSwapAppointments(t, h)
	_, err := h.db.Exec(`UPDATE appointments SET actor_id='g',source='guardian' WHERE id='swap-source';
UPDATE patients SET canonical_id='q' WHERE id='p';
UPDATE settings SET value=json_set(value,'$.dailyLimits',json('[{"day":2,"normal":0,"urgent":0}]'),'$.portalLimits',json('{"daily":0,"total":0}'));
INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('swap-payment','p','cash',3000,'s','now');
INSERT INTO appointment_advances(id,appointment_id,payment_id,amount_minor,state,actor_id,created_at,updated_at,reason) VALUES('swap-advance','swap-source','swap-payment',3000,'held','s','now','now','held before swap');
INSERT INTO payment_reports(id,patient_id,amount_minor,channel_id,channel_snapshot,reference,transferred_at,created_by,created_at) VALUES('swap-report','p',2000,'bank','{}','before','2026-10-06T09:00:00Z','s','now');
INSERT INTO appointment_transfer_reports(report_id,appointment_id,state,actor_id,created_at,updated_at,reason) VALUES('swap-report','swap-source','linked','s','now','now','linked before swap')`)
	if err != nil {
		t.Fatal(err)
	}
	before := map[string]string{}
	for _, table := range []string{"payments", "payment_reports", "appointment_advances", "appointment_transfer_reports"} {
		data, err := rows(context.Background(), h.db, "SELECT * FROM "+table+" ORDER BY 1")
		if err != nil {
			t.Fatal(err)
		}
		before[table] = core.JSON(data)
	}
	code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "funded-swap")
	if code != 200 {
		t.Fatal("unchanged same-day quotas must allow time swap", code, out)
	}
	var patient, actor, source string
	var price int64
	if err := h.db.QueryRow(`SELECT patient_id,actor_id,source,price_minor FROM appointments WHERE id='swap-source'`).Scan(&patient, &actor, &source, &price); err != nil || patient != "p" || actor != "g" || source != "guardian" || price != 12345 {
		t.Fatal("original identity and quote changed", patient, actor, source, price, err)
	}
	for table, want := range before {
		data, err := rows(context.Background(), h.db, "SELECT * FROM "+table+" ORDER BY 1")
		if err != nil || core.JSON(data) != want {
			t.Fatal("financial links changed", table, data, want, err)
		}
	}
}

func TestAppointmentSwapRollbackAndConcurrentWinner(t *testing.T) {
	for _, trigger := range []string{
		`CREATE TRIGGER reject_swap_target BEFORE UPDATE ON appointments WHEN OLD.id='swap-target' BEGIN SELECT RAISE(ABORT,'synthetic second update failure'); END`,
		`CREATE TRIGGER reject_swap_history BEFORE INSERT ON registry_history WHEN NEW.patient_id='q' BEGIN SELECT RAISE(ABORT,'synthetic history failure'); END`,
		`CREATE TRIGGER reject_swap_outbox BEFORE INSERT ON outbox WHEN NEW.action='appointment.update' BEGIN SELECT RAISE(ABORT,'synthetic invalidation failure'); END`,
	} {
		t.Run(trigger, func(t *testing.T) {
			h := setup(t)
			seedSwapAppointments(t, h)
			if _, err := h.db.Exec(trigger); err != nil {
				t.Fatal(err)
			}
			before := swapState(t, h)
			code, _ := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "rollback-swap")
			if code < 400 || swapState(t, h) != before {
				t.Fatal("failed atomic swap did not roll back", code)
			}
		})
	}
	t.Run("one winner", func(t *testing.T) {
		h := setup(t)
		seedSwapAppointments(t, h)
		codes := make(chan int, 2)
		var wg sync.WaitGroup
		for i := 0; i < 2; i++ {
			wg.Add(1)
			go func(i int) {
				defer wg.Done()
				code, _ := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), fmt.Sprintf("concurrent-swap-%d", i))
				codes <- code
			}(i)
		}
		wg.Wait()
		close(codes)
		wins, conflicts := 0, 0
		for code := range codes {
			if code == 200 {
				wins++
			} else if code == 409 {
				conflicts++
			}
		}
		if wins != 1 || conflicts != 1 {
			t.Fatal(wins, conflicts)
		}
	})
}

func TestAppointmentSwapRechecksCurrentAuthorityBeforeReplay(t *testing.T) {
	h := setup(t)
	seedSwapAppointments(t, h)
	code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "authorized-swap")
	if code != 200 {
		t.Fatal(code, out)
	}
	before := swapState(t, h)
	for _, statement := range []string{
		`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`,
		`UPDATE users SET permissions='["*"]',must_change=1 WHERE id='s'`,
		`UPDATE users SET must_change=0,active=0 WHERE id='s'`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
		code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "authorized-swap")
		if code != 403 || swapState(t, h) != before {
			t.Fatal("revoked authority replayed or mutated swap", code, out)
		}
	}
}

func TestAppointmentSwapUsesSelectedCairoDayAcrossDST(t *testing.T) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	for _, day := range []string{"2026-10-14", "2026-04-24", "2026-10-30"} {
		t.Run(day, func(t *testing.T) {
			h := setup(t)
			seedSwapAppointments(t, h)
			source, err := time.ParseInLocation("2006-01-02 15:04", day+" 01:10", loc)
			if err != nil {
				t.Fatal(err)
			}
			target := source.Add(time.Hour)
			h.e.Now = func() time.Time { return source.Add(-2 * time.Hour) }
			if _, err := h.db.Exec(`DELETE FROM appointments WHERE id='swap-other'; UPDATE settings SET value=json_set(value,'$.opens','00:00','$.closes','23:55')`); err != nil {
				t.Fatal(err)
			}
			for _, booking := range []struct {
				id    string
				start time.Time
			}{{"swap-source", source}, {"swap-target", target}} {
				if _, err := h.db.Exec(`UPDATE appointments SET start_at=?,end_at=? WHERE id=?`, core.Time(booking.start), core.Time(booking.start.Add(20*time.Minute)), booking.id); err != nil {
					t.Fatal(err)
				}
			}
			body := strings.Replace(swapBody(1, 1), "2026-10-06", day, 1)
			code, out := h.call("staff", "POST", "appointments/swap-source/swap", body, "cairo-swap")
			if code != 200 {
				t.Fatal("selected Cairo civil date must allow future swap across UTC date/DST", code, out)
			}
			var start string
			if err := h.db.QueryRow(`SELECT start_at FROM appointments WHERE id='swap-source'`).Scan(&start); err != nil || start != core.Time(target) {
				t.Fatal(start, target, err)
			}
		})
	}
}

func TestAppointmentSwapHTTPRightsAndStrictCommandBody(t *testing.T) {
	for _, tc := range []struct {
		name, permission, body, key string
		want                        int
	}{
		{"queue manager lacks booking permission", "queue.manage", swapBody(1, 1), "forbidden", 403},
		{"reader lacks mutation permission", "patients.read", swapBody(1, 1), "forbidden", 403},
		{"idempotency required", "appointments.manage", swapBody(1, 1), "", 400},
		{"unknown input rejected", "appointments.manage", strings.TrimSuffix(swapBody(1, 1), "}") + `,"startAt":"2026-10-06T15:00:00Z"}`, "invalid", 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			seedSwapAppointments(t, h)
			before := swapState(t, h)
			r := httptest.NewRequest("POST", "/api/v1/staff/appointments/swap-source/swap", strings.NewReader(tc.body))
			r.Header.Set("Idempotency-Key", tc.key)
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{tc.permission}}))
			w := httptest.NewRecorder()
			h.mux.ServeHTTP(w, r)
			if w.Code != tc.want || swapState(t, h) != before {
				t.Fatal("denied or malformed command changed state", w.Code, w.Body.String())
			}
		})
	}
}

func TestAppointmentSwapResponseProjectsFinancialRightsForFreshAndCachedResults(t *testing.T) {
	for _, cached := range []bool{false, true} {
		t.Run(fmt.Sprintf("cached=%v", cached), func(t *testing.T) {
			h := setup(t)
			seedSwapAppointments(t, h)
			if cached {
				code, out := registrationCall(t, h, "POST", "appointments/swap-source/swap", swapBody(1, 1), "projected-swap", "appointments.manage", "payments.record")
				if code != 200 || out["data"].(map[string]any)["appointments"].([]any)[0].(map[string]any)["priceMinor"] != float64(12345) {
					t.Fatal("financially authorized result lost saved quote", code, out)
				}
			}
			if _, err := h.db.Exec(`UPDATE users SET permissions='["appointments.manage"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			code, out := registrationCall(t, h, "POST", "appointments/swap-source/swap", swapBody(1, 1), "projected-swap", "appointments.manage")
			if code != 200 {
				t.Fatal(code, out)
			}
			for _, item := range out["data"].(map[string]any)["appointments"].([]any) {
				if _, exists := item.(map[string]any)["priceMinor"]; exists {
					t.Fatal("booking-only response disclosed financial quote", cached, out)
				}
			}
			// Project each response without rewriting the immutable stored result.
			if _, err := h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			code, out = registrationCall(t, h, "POST", "appointments/swap-source/swap", swapBody(1, 1), "projected-swap", "appointments.manage", "payments.record")
			if code != 200 || out["data"].(map[string]any)["appointments"].([]any)[0].(map[string]any)["priceMinor"] != float64(12345) {
				t.Fatal("response projection rewrote authoritative cached result", code, out)
			}
		})
	}
}
