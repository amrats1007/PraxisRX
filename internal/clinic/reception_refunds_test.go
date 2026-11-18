package clinic

import (
	"fmt"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func receptionRefundFixture(t *testing.T, status, mode string) *harness {
	h := setup(t)
	for _, q := range []string{
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES('booking','p','','','consultation','normal','staff',10000,'scheduled','s','2026-10-06T08:00:00Z')`,
		`UPDATE visits SET appointment_id='booking' WHERE id='v'`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.db.Exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('booking',?,?)`, mode, map[string]string{"transfer": "wallet"}[mode]); err != nil {
		t.Fatal(err)
	}
	if status == "scheduled" || status == "booking-cancelled" {
		if _, err := h.db.Exec(`DELETE FROM visits WHERE id='v'`); err != nil {
			t.Fatal(err)
		}
		if status == "booking-cancelled" {
			_, _ = h.db.Exec(`UPDATE appointments SET status='cancelled' WHERE id='booking'`)
		}
	} else if _, err := h.db.Exec(`UPDATE visits SET status=? WHERE id='v'`, status); err != nil {
		t.Fatal(err)
	}
	return h
}

func refundRead(t *testing.T, h *harness, kind, id string) map[string]any {
	t.Helper()
	code, out := h.call("staff", "GET", "reception/"+kind+"/"+id+"/refund-options", "", "")
	if code != 200 {
		t.Fatalf("options %d %v", code, out)
	}
	return out["data"].(map[string]any)
}

func TestReceptionRefundDirectForEveryStatus(t *testing.T) {
	for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled", "scheduled", "booking-cancelled"} {
		for _, mode := range []string{"cash", "transfer"} {
			t.Run(status+"/"+mode, func(t *testing.T) {
				h := receptionRefundFixture(t, status, mode)
				kind, id := "visits", "v"
				priority, source := "urgent", "عيادة محوّلة"
				if status == "scheduled" || status == "booking-cancelled" {
					kind, id = "appointments", "booking"
					priority, source = "normal", "staff"
				} else {
					if _, err := h.db.Exec(`UPDATE visits SET priority='urgent' WHERE id='v'`); err != nil {
						t.Fatal(err)
					}
					if _, err := h.db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source) VALUES('v','2026-10-06',?)`, source); err != nil {
						t.Fatal(err)
					}
				}
				options := refundRead(t, h, kind, id)
				if options["priority"] != priority || options["source"] != source {
					t.Fatal("refund details differ from current registration", options)
				}
				if kind == "visits" {
					linked := refundRead(t, h, "appointments", "booking")
					if linked["priority"] != priority || linked["source"] != source {
						t.Fatal("linked booking lost current visit details", linked)
					}
				}
				if options["feeMinor"] != float64(10000) || options["refundableMinor"] != float64(10000) || options["paymentMode"] != mode {
					t.Fatal(options)
				}
				body := core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "Patient refund", "snapshot": options["snapshot"]})
				path := "reception/" + kind + "/" + id + "/refunds"
				code, out := h.call("staff", "POST", path, body, "refund")
				if code != 200 || out["data"].(map[string]any)["status"] != "executed" {
					t.Fatal(code, out)
				}
				code, replay := h.call("staff", "POST", path, body, "refund")
				if code != 200 || core.JSON(out) != core.JSON(replay) {
					t.Fatal("unsafe replay", code, replay)
				}
				if got := refundRead(t, h, kind, id); got["refundableMinor"] != float64(0) || got["refundedMinor"] != float64(10000) {
					t.Fatal(got)
				}
				for _, table := range []string{"payments", "charges", "payment_allocations"} {
					var n int
					if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
						t.Fatal("registration refund fabricated ledger data", table, n, err)
					}
				}
			})
		}
	}
}

func TestReceptionRefundPartialCapacitySharedAcrossBookingAndVisit(t *testing.T) {
	h := receptionRefundFixture(t, "waiting", "cash")
	options := refundRead(t, h, "appointments", "booking")
	body := core.JSON(map[string]any{"kind": "partial", "amountMinor": 3000, "reason": "Part returned", "snapshot": options["snapshot"]})
	if code, out := h.call("staff", "POST", "reception/appointments/booking/refunds", body, "partial"); code != 200 {
		t.Fatal(code, out)
	}
	got := refundRead(t, h, "visits", "v")
	if got["refundableMinor"] != float64(7000) {
		t.Fatal(got)
	}
	// A stale second window cannot turn a previously reviewed full amount into a new refund.
	if code, _ := h.call("staff", "POST", "reception/visits/v/refunds", core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "stale", "snapshot": options["snapshot"]}), "stale"); code != 409 {
		t.Fatal(code)
	}
	for i, amount := range []int{0, -1, 7000, 7001} {
		body = core.JSON(map[string]any{"kind": "partial", "amountMinor": amount, "reason": "invalid", "snapshot": got["snapshot"]})
		code, _ := h.call("staff", "POST", "reception/visits/v/refunds", body, fmt.Sprint("invalid", i))
		if code < 400 {
			t.Fatal(amount, code)
		}
	}
	body = core.JSON(map[string]any{"kind": "full", "amountMinor": 7000, "reason": "Remainder returned", "snapshot": got["snapshot"]})
	if code, out := h.call("staff", "POST", "reception/visits/v/refunds", body, "remaining"); code != 200 {
		t.Fatal(code, out)
	}
	if got := refundRead(t, h, "appointments", "booking"); got["refundableMinor"] != float64(0) {
		t.Fatal(got)
	}
	// Raising the edited booking price cannot manufacture another refundable fee.
	_, _ = h.db.Exec(`UPDATE appointments SET price_minor=20000 WHERE id='booking'`)
	if got := refundRead(t, h, "visits", "v"); got["feeMinor"] != float64(10000) || got["refundableMinor"] != float64(0) {
		t.Fatal(got)
	}
}

func TestReceptionRefundUnpaidAndTamperedReadOnlyFieldsRejected(t *testing.T) {
	h := receptionRefundFixture(t, "waiting", "later")
	options := refundRead(t, h, "visits", "v")
	if options["refundableMinor"] != float64(0) {
		t.Fatal(options)
	}
	if code, _ := h.call("staff", "POST", "reception/visits/v/refunds", core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "unpaid", "snapshot": options["snapshot"]}), "unpaid"); code != 409 {
		t.Fatal(code)
	}
	_, _ = h.db.Exec(`UPDATE appointment_payment_choices SET payment_mode='cash' WHERE appointment_id='booking'`)
	options = refundRead(t, h, "visits", "v")
	if code, _ := h.call("staff", "POST", "reception/visits/v/refunds", core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "tampered", "snapshot": options["snapshot"], "feeMinor": 1, "paymentMode": "transfer"}), "tampered"); code != 400 {
		t.Fatal(code)
	}
	_, _ = h.db.Exec(`UPDATE users SET permissions='["refunds.request"]' WHERE id='s'`)
	if code, _ := h.call("staff", "POST", "reception/visits/v/refunds", core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "unauthorized", "snapshot": options["snapshot"]}), "unauthorized"); code != 403 {
		t.Fatal(code)
	}
}

func TestReceptionRefundExistingLedgerExecutesAndReleasesOnlyVisitFunds(t *testing.T) {
	h := visitRefundFixture(t)
	if _, err := h.db.Exec(`INSERT INTO register_sessions(id,opened_by,opening_minor,opened_at) VALUES('register','s',0,'2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	options := refundRead(t, h, "visits", "v")
	if options["feeMinor"] != float64(10000) || options["refundableMinor"] != float64(10000) {
		t.Fatal(options)
	}
	body := core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "Return collected fee", "snapshot": options["snapshot"]})
	code, out := h.call("staff", "POST", "reception/visits/v/refunds", body, "direct-ledger")
	if code != 200 {
		t.Fatal(code, out)
	}
	var executed, allocated, unrelated int64
	if err := h.db.QueryRow(`SELECT SUM(amount_minor) FROM refunds WHERE status='executed'`).Scan(&executed); err != nil || executed != 10000 {
		t.Fatal(executed, err)
	}
	if err := h.db.QueryRow(`SELECT SUM(amount_minor) FROM payment_allocations WHERE charge_id='fee'`).Scan(&allocated); err != nil || allocated != 0 {
		t.Fatal(allocated, err)
	}
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM refunds WHERE payment_id='unrelated'`).Scan(&unrelated); err != nil || unrelated != 0 {
		t.Fatal(unrelated, err)
	}
	if got := refundRead(t, h, "visits", "v"); got["refundableMinor"] != float64(0) || got["refundedMinor"] != float64(10000) {
		t.Fatal(got)
	}
	// The previous request workflow must not be able to refund the same fee again.
	code, out = h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"full","amountMinor":10000,"reason":"duplicate"}`, "old-workflow")
	if code != 409 {
		t.Fatal(code, out)
	}
	_, _ = h.db.Exec(`UPDATE users SET permissions='["refunds.request"]' WHERE id='s'`)
	if code, _ = h.call("staff", "POST", "reception/visits/v/refunds", body, "direct-ledger"); code != 403 {
		t.Fatal("revoked replay executed", code)
	}
}

func TestReceptionRefundLedgerCashFailureRollsBackWholeRefund(t *testing.T) {
	h := visitRefundFixture(t)
	options := refundRead(t, h, "visits", "v")
	body := core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "Closed register", "snapshot": options["snapshot"]})
	if code, _ := h.call("staff", "POST", "reception/visits/v/refunds", body, "closed-register"); code != 409 {
		t.Fatal(code)
	}
	var count, allocated int64
	if err := h.db.QueryRow(`SELECT (SELECT COUNT(*) FROM refunds)+(SELECT COUNT(*) FROM reception_refunds)`).Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
	if err := h.db.QueryRow(`SELECT SUM(amount_minor) FROM payment_allocations WHERE charge_id='fee'`).Scan(&allocated); err != nil || allocated != 10000 {
		t.Fatal(allocated, err)
	}
}

func TestReceptionRefundRegistrationAppearsInStaffRefundHistory(t *testing.T) {
	h := receptionRefundFixture(t, "cancelled", "transfer")
	options := refundRead(t, h, "visits", "v")
	body := core.JSON(map[string]any{"kind": "partial", "amountMinor": 2500, "reason": "Registered return", "snapshot": options["snapshot"]})
	if code, out := h.call("staff", "POST", "reception/visits/v/refunds", body, "history"); code != 200 {
		t.Fatal(code, out)
	}
	code, out := h.call("staff", "GET", "refunds?patientId=p", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	items := out["data"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["status"] != "executed" || items[0].(map[string]any)["source"] != "registration" {
		t.Fatal(items)
	}
}

func TestReceptionRefundBookingAdvancePreservesOtherBooking(t *testing.T) {
	h, payment := advanceFixture(t)
	h.expect("staff", "appointments/a/advance-payments", core.JSON(map[string]any{"paymentId": payment, "amountMinor": 6000, "reason": "first booking"}), "first-hold", 200)
	h.expect("staff", "appointments/a2/advance-payments", core.JSON(map[string]any{"paymentId": payment, "amountMinor": 4000, "reason": "other booking"}), "other-hold", 200)
	options := refundRead(t, h, "appointments", "a")
	if options["refundableMinor"] != float64(6000) {
		t.Fatal(options)
	}
	code, out := h.call("staff", "POST", "reception/appointments/a/refunds", core.JSON(map[string]any{"kind": "partial", "amountMinor": 3000, "reason": "Partial advance return", "snapshot": options["snapshot"]}), "advance-refund")
	if code != 200 {
		t.Fatal(code, out)
	}
	for id, want := range map[string]int64{"a": 3000, "a2": 4000} {
		var held int64
		if err := h.db.QueryRow(`SELECT COALESCE(SUM(amount_minor),0) FROM appointment_advances WHERE appointment_id=? AND state='held'`, id).Scan(&held); err != nil || held != want {
			t.Fatal(id, held, want, err)
		}
	}
}

func TestReceptionRefundRegistrationReturnCannotBeRefundedAgainAfterLedgerAllocation(t *testing.T) {
	h := receptionRefundFixture(t, "waiting", "cash")
	options := refundRead(t, h, "visits", "v")
	if code, out := h.call("staff", "POST", "reception/visits/v/refunds", core.JSON(map[string]any{"kind": "partial", "amountMinor": 3000, "reason": "Registration return", "snapshot": options["snapshot"]}), "registration"); code != 200 {
		t.Fatal(code, out)
	}
	for _, q := range []string{
		`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('fee','p','v','consultation',10000,'s','now')`,
		`INSERT INTO payments(id,patient_id,visit_id,method,amount_minor,reference,actor_id,created_at) VALUES('receipt','p','v','transfer',10000,'old receipt','s','now')`,
		`INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('allocation','receipt','fee',10000,'historical','s','now')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if got := refundRead(t, h, "visits", "v"); got["refundableMinor"] != float64(7000) {
		t.Fatal(got)
	}
	code, out := h.call("staff", "GET", "visits/v/refund-options", "", "")
	if code != 200 || out["data"].(map[string]any)["refundableMinor"] != float64(7000) {
		t.Fatal(code, out)
	}
	if code, out := h.call("staff", "POST", "visits/v/refund-requests", `{"kind":"partial","amountMinor":7001,"reason":"duplicate amount"}`, "duplicate"); code != 409 {
		t.Fatal(code, out)
	}
}

func TestReceptionRefundApplicationClosuresCoverActualEffects(t *testing.T) {
	for _, tc := range []struct {
		ledger bool
		closed string
		want   int
	}{{false, "refunds", 423}, {false, "payments", 200}, {true, "payments", 423}} {
		t.Run(fmt.Sprintf("ledger=%t/closed=%s", tc.ledger, tc.closed), func(t *testing.T) {
			h := receptionRefundFixture(t, "waiting", "transfer")
			if tc.ledger {
				for _, q := range []string{`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('fee','p','v','consultation',10000,'s','now')`, `INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('receipt','p','transfer',10000,'s','now')`, `INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES('allocation','receipt','fee',10000,'paid','s','now')`} {
					if _, err := h.db.Exec(q); err != nil {
						t.Fatal(err)
					}
				}
			}
			_, err := h.db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES(?,1,1,'s','now')`, tc.closed)
			if err != nil {
				t.Fatal(err)
			}
			options := refundRead(t, h, "visits", "v")
			code, out := h.call("staff", "POST", "reception/visits/v/refunds", core.JSON(map[string]any{"kind": "full", "amountMinor": 10000, "reason": "Closure check", "snapshot": options["snapshot"]}), "closure")
			if code != tc.want {
				t.Fatal(code, out)
			}
		})
	}
}
