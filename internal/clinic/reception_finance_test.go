package clinic

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"sync"
	"testing"
)

func advanceFixture(t *testing.T) (*harness, string) {
	t.Helper()
	h := setup(t)
	for _, q := range []string{`UPDATE users SET permissions='["*"]' WHERE id='s'`, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('a','p','2026-10-07T09:00:00Z','2026-10-07T09:20:00Z','consultation','normal','phone',10000,'s','2026-10-06T09:00:00Z'),('a2','p','2026-10-08T09:00:00Z','2026-10-08T09:20:00Z','consultation','normal','phone',10000,'s','2026-10-06T09:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	h.create("register/open", `{"openingMinor":0}`, "open")
	p := h.create("payments/cash", `{"patientId":"p","amountMinor":10000}`, "cash")
	return h, p
}
func TestAdvanceLinkDoesNotIssuePayment(t *testing.T) {
	h, p := advanceFixture(t)
	body := fmt.Sprintf(`{"paymentId":%q,"amountMinor":6000,"reason":"booking advance"}`, p)
	h.expect("staff", "appointments/a/advance-payments", body, "hold", 200)
	h.expect("staff", "appointments/a/advance-payments", body, "hold", 200)
	var payments, links int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM payments").Scan(&payments); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointment_advances WHERE state='held' AND amount_minor=6000").Scan(&links); err != nil {
		t.Fatal(err)
	}
	if payments != 1 || links != 1 {
		t.Fatal(payments, links)
	}
}
func TestAdvancePledgesCannotExceedUsableCredit(t *testing.T) {
	for _, concurrent := range []bool{false, true} {
		t.Run(fmt.Sprint(concurrent), func(t *testing.T) {
			h, p := advanceFixture(t)
			codes := make(chan int, 2)
			run := func(i int, amount int) {
				c, _ := h.call("staff", "POST", fmt.Sprintf("appointments/a%v/advance-payments", map[int]string{0: "", 1: "2"}[i]), fmt.Sprintf(`{"paymentId":%q,"amountMinor":%d,"reason":"reserve"}`, p, amount), fmt.Sprintf("hold%d", i))
				codes <- c
			}
			if concurrent {
				var wg sync.WaitGroup
				for i, amount := range []int{6000, 5000} {
					wg.Add(1)
					go func(i, amount int) { defer wg.Done(); run(i, amount) }(i, amount)
				}
				wg.Wait()
			} else {
				run(0, 6000)
				run(1, 5000)
			}
			c1, c2 := <-codes, <-codes
			if !((c1 == 200 && c2 == 409) || (c1 == 409 && c2 == 200)) {
				t.Fatal(c1, c2)
			}
			var held int64
			if err := h.db.QueryRow("SELECT SUM(amount_minor) FROM appointment_advances WHERE state='held'").Scan(&held); err != nil {
				t.Fatal(err)
			}
			if held != 5000 && held != 6000 {
				t.Fatal(held)
			}
			if _, err := h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',10000,'s','now')`); err != nil {
				t.Fatal(err)
			}
			h.expect("staff", "payments/"+p+"/allocations", `{"chargeId":"c","amountMinor":6000,"reason":"cannot spend held funds"}`, "spend", 409)
		})
	}
}

func TestVisitReadinessUsesAllocatedConsultationCharge(t *testing.T) {
	h, p := advanceFixture(t)
	if _, err := h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',10000,'s','now')`); err != nil {
		t.Fatal(err)
	}
	check := func(want bool, amount int64) {
		t.Helper()
		tx, err := h.db.Begin()
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		r, err := New(h.e).VisitPaymentReadinessTx(t.Context(), tx, "v")
		if err != nil || r.Settled != want || r.OutstandingMinor != amount {
			t.Fatal(r, err)
		}
	}
	check(false, 10000)
	h.expect("staff", "payments/"+p+"/allocations", `{"chargeId":"c","amountMinor":10000,"reason":"settle visit"}`, "allocate", 200)
	check(true, 0)
	h.expect("staff", "payments/"+p+"/allocations", `{"chargeId":"c","amountMinor":-10000,"reason":"release"}`, "release", 200)
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels','[{"id":"bank","enabled":true}]','now')`); err != nil {
		t.Fatal(err)
	}
	h.create("transfer-reports", `{"patientId":"p","visitId":"v","amountMinor":10000,"channelId":"bank","reference":"pending","transferredAt":"2026-10-06T08:00:00Z"}`, "pending")
	check(false, 10000)
}
func TestAdvanceRefundReducesPledgeAndReadiness(t *testing.T) {
	h, p := advanceFixture(t)
	h.expect("staff", "appointments/a/advance-payments", fmt.Sprintf(`{"paymentId":%q,"amountMinor":6000,"reason":"hold"}`, p), "hold", 200)
	if _, err := h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',4000,'s','now')`); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "payments/"+p+"/allocations", `{"chargeId":"c","amountMinor":4000,"reason":"settle"}`, "allocate", 200)
	refund := h.create("refunds", fmt.Sprintf(`{"paymentId":%q,"amountMinor":7000,"reason":"reimbursement"}`, p), "refund")
	var allocated, held int64
	if err := h.db.QueryRow(`SELECT SUM(amount_minor) FROM payment_allocations`).Scan(&allocated); err != nil || allocated != 4000 {
		t.Fatal(allocated, err)
	}
	h.expect("staff", "refunds/"+refund+"/approve", `{"version":1}`, "approve", 200)
	h.expect("staff", "refunds/"+refund+"/execute", `{"version":2,"reference":"cash"}`, "execute", 200)
	if err := h.db.QueryRow(`SELECT SUM(amount_minor) FROM payment_allocations`).Scan(&allocated); err != nil || allocated != 3000 {
		t.Fatal(allocated, err)
	}
	if err := h.db.QueryRow(`SELECT COALESCE(SUM(amount_minor),0) FROM appointment_advances WHERE state='held'`).Scan(&held); err != nil || held != 0 {
		t.Fatal(held, err)
	}
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	r, err := New(h.e).VisitPaymentReadinessTx(t.Context(), tx, "v")
	if err != nil || r.Settled || r.OutstandingMinor != 1000 {
		t.Fatal(r, err)
	}
}

func TestAdvanceGuardianContractAndLegacyTransferHash(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels','[{"id":"bank","enabled":true}]','now')`); err != nil {
		t.Fatal(err)
	}
	h.expect("guardian", "transfer-reports", `{"patientId":"p","appointmentId":"","amountMinor":100,"channelId":"bank","reference":"g","transferredAt":"2026-10-06T08:00:00Z"}`, "guardian", 400)
	body := `{"patientId":"p","visitId":"","amountMinor":100,"channelId":"bank","reference":"legacy","transferredAt":"2026-10-06T08:00:00Z","proofId":""}`
	h.expect("staff", "transfer-reports", body, "legacy", 200)
	var hash string
	if err := h.db.QueryRow(`SELECT payload_hash FROM commands WHERE command_key='legacy'`).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256([]byte(body))
	if hash != hex.EncodeToString(digest[:]) {
		t.Fatal("legacy idempotency hash changed", hash)
	}
}
func TestAdvanceStoredAuthorityAndCanonicalPatientBoundary(t *testing.T) {
	h, p := advanceFixture(t)
	body := fmt.Sprintf(`{"paymentId":%q,"amountMinor":6000,"reason":"advance"}`, p)
	h.expect("staff", "appointments/a/advance-payments", body, "hold", 200)
	if _, err := h.db.Exec(`UPDATE users SET permissions='[]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "appointments/a/advance-payments", body, "hold", 403)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'; INSERT INTO patients(id,name,created_at) VALUES('sibling','Other child','now'); UPDATE appointments SET patient_id='sibling' WHERE id='a2'`); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "appointments/a2/advance-payments", fmt.Sprintf(`{"paymentId":%q,"amountMinor":100,"reason":"different child"}`, p), "sibling", 400)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='p' WHERE id='sibling'`); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "appointments/a2/advance-payments", fmt.Sprintf(`{"paymentId":%q,"amountMinor":100,"reason":"merged same child"}`, p), "alias", 200)
	var patient string
	if err := h.db.QueryRow(`SELECT patient_id FROM payments WHERE id=?`, p).Scan(&patient); err != nil || patient != "p" {
		t.Fatal(patient, err)
	}
}
func TestVisitReadinessMissingOriginalAndAdjustmentAreTransactional(t *testing.T) {
	h := setup(t)
	s := New(h.e)
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.VisitPaymentReadinessTx(t.Context(), tx, "v"); err == nil || err.Error() != "consultation_charge_missing" {
		t.Fatal(err)
	}
	tx.Rollback()
	if _, err = h.db.Exec(`INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',10000,'s','now')`); err != nil {
		t.Fatal(err)
	}
	tx, err = h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	ctx := core.WithActor(t.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}})
	if _, err = s.AdjustConsultationTx(ctx, tx, "v", -10000, "waiver"); err != nil {
		t.Fatal(err)
	}
	state, err := s.VisitPaymentReadinessTx(ctx, tx, "v")
	if err != nil || !state.Settled || state.AdjustedMinor != 0 {
		t.Fatal(state, err)
	}
	tx.Rollback()
	var count int
	if err = h.db.QueryRow(`SELECT COUNT(*) FROM charges`).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
}

// Regression: a no-match visit must not walk unrelated transfer-report history.
// EXPLAIN uses the exact statement executed by PendingVisitTransferTx.
func TestReadinessPendingVisitQueryUsesExactIndexedProbes(t *testing.T) {
	h := setup(t)
	rs, err := h.db.Query("EXPLAIN QUERY PLAN "+pendingVisitTransferQuery, "v", "v")
	if err != nil {
		t.Fatal(err)
	}
	defer rs.Close()
	var direct, links, visit bool
	for rs.Next() {
		var id, parent, unused int
		var detail string
		if err = rs.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		t.Log(detail)
		if strings.Contains(detail, "SCAN r") || strings.Contains(detail, "SCAN l") {
			t.Error("pending lookup scans global report/link history:", detail)
		}
		direct = direct || (strings.Contains(detail, "SEARCH r") && strings.Contains(detail, "visit_id=?"))
		links = links || (strings.Contains(detail, "SEARCH l") && strings.Contains(detail, "appointment_id=?"))
		visit = visit || (strings.Contains(detail, "SEARCH v") && strings.Contains(detail, "id=?"))
	}
	if err = rs.Err(); err != nil {
		t.Fatal(err)
	}
	if !direct || !links || !visit {
		t.Errorf("exact indexed probes missing: direct=%v links=%v visit=%v", direct, links, visit)
	}
}
