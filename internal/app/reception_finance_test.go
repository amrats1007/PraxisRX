package app

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"sync"
	"testing"
	"time"
)

func financeAppFixture(t *testing.T) (*App, fileClient) {
	t.Helper()
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	worker := fileActor(t, a, "cashier", "staff", []string{"*"})
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('child','Child','now')`)
	execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}','now'),('vitals','{"fields":[{"key":"weight","unit":"kg","required":true}]}','now'),('paymentChannels','[{"id":"bank","enabled":true}]','now')`)
	execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('booking','child','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone',10000,'cashier','now')`)
	execFixture(t, a, `INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('receipt','child','cash',12000,'cashier','now')`)
	return a, worker
}
func TestAttendanceDoesNotAllocateHistoricalAdvance(t *testing.T) {
	a, w := financeAppFixture(t)
	body := `{"paymentId":"receipt","amountMinor":12000,"reason":"advance"}`
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "hold", body), 200)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/visits", "arrive", `{"patientId":"child","appointmentId":"booking"}`), 200)
		}()
	}
	wg.Wait()
	var amount, count, payments int64
	if err := a.Engine.DB.QueryRow(`SELECT COALESCE(SUM(amount_minor),0),COUNT(*) FROM payment_allocations`).Scan(&amount, &count); err != nil || amount != 0 || count != 0 {
		t.Fatal(amount, count, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM payments`).Scan(&payments); err != nil || payments != 1 {
		t.Fatal(payments, err)
	}
	response := fileJSON(t, a, w, "GET", "/api/v1/staff/reception/day?payment=unpaid", "", "")
	fileStatus(t, response, 200)
	rows := fileData(t, response)["rows"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["readiness"].(map[string]any)["paymentStatus"] != "unpaid" {
		t.Fatal(rows)
	}
}
func TestAdvanceCancellationReleasesOnlyPledge(t *testing.T) {
	a, w := financeAppFixture(t)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "hold", `{"paymentId":"receipt","amountMinor":6000,"reason":"advance"}`), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/cancel", "cancel", `{"version":1,"reason":"cancel booking"}`), 200)
	var amount, payments, history int64
	var state string
	if err := a.Engine.DB.QueryRow(`SELECT amount_minor,state FROM appointment_advances`).Scan(&amount, &state); err != nil || amount != 0 || state != "released" {
		t.Fatal(amount, state, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM payments`).Scan(&payments); err != nil || payments != 1 {
		t.Fatal(payments, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM appointment_advance_history`).Scan(&history); err != nil || history != 2 {
		t.Fatal(history, err)
	}
}
func TestAdvanceStalePermissionReplayRejected(t *testing.T) {
	a, w := financeAppFixture(t)
	body := `{"paymentId":"receipt","amountMinor":6000,"reason":"advance"}`
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "hold", body), 200)
	execFixture(t, a, `UPDATE users SET permissions='["appointments.manage"]' WHERE id='cashier'`)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "hold", body), 403)
}
func TestAdvanceLinkedTransferVerificationReservesBeforeOtherVisit(t *testing.T) {
	for _, attend := range []bool{false, true} {
		t.Run(fmt.Sprint(attend), func(t *testing.T) {
			a, w := financeAppFixture(t)
			report := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", `{"patientId":"child","appointmentId":"booking","amountMinor":10000,"channelId":"bank","reference":"ref","transferredAt":"2026-10-06T08:00:00Z"}`)
			fileStatus(t, report, 200)
			id := fileData(t, report)["id"].(string)
			if attend {
				fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/visits", "arrive", `{"patientId":"child","appointmentId":"booking"}`), 200)
				seedHistoricalConsultation(t, a)
			}
			verify := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports/"+id+"/verify", "verify", `{}`)
			fileStatus(t, verify, 200)
			fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports/"+id+"/verify", "verify", `{}`), 200)
			payment := fileData(t, verify)["paymentId"].(string)
			var amount int64
			var state string
			if err := a.Engine.DB.QueryRow(`SELECT amount_minor,state FROM appointment_advances WHERE payment_id=?`, payment).Scan(&amount, &state); err != nil || amount != 10000 {
				t.Fatal(amount, state, err)
			}
			want := "held"
			if attend {
				want = "allocated"
			}
			if state != want {
				t.Fatal(state, want)
			}
		})
	}
}
func TestZeroPriceVisitRequiresNoReceipt(t *testing.T) {
	a, w := financeAppFixture(t)
	execFixture(t, a, `DELETE FROM payments`)
	execFixture(t, a, `UPDATE appointments SET price_minor=0`)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/visits", "arrive", `{"patientId":"child","appointmentId":"booking"}`), 200)
	response := fileJSON(t, a, w, "GET", "/api/v1/staff/reception/day?payment=unpaid", "", "")
	fileStatus(t, response, 200)
	if rows := fileData(t, response)["rows"].([]any); len(rows) != 1 {
		t.Fatal(rows)
	}
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM payments`).Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
}

func TestHistoricalAdvancePendingRefundPreservesExistingAllocation(t *testing.T) {
	a, w := financeAppFixture(t)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/register/open", "open", `{"openingMinor":0}`), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "hold", `{"paymentId":"receipt","amountMinor":10000,"reason":"already promised"}`), 200)
	refund := fileJSON(t, a, w, "POST", "/api/v1/staff/refunds", "refund", `{"paymentId":"receipt","amountMinor":8000,"reason":"requested later"}`)
	fileStatus(t, refund, 200)
	id := fileData(t, refund)["id"].(string)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "new-hold", `{"paymentId":"receipt","amountMinor":1,"reason":"competing promise"}`), 409)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/refunds/"+id+"/approve", "approve", `{"version":1}`), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/visits", "arrive", `{"patientId":"child","appointmentId":"booking"}`), 200)
	seedHistoricalConsultation(t, a)
	var charge string
	var allocated, held int64
	if err := a.Engine.DB.QueryRow(`SELECT id FROM charges WHERE description='consultation'`).Scan(&charge); err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT SUM(amount_minor) FROM payment_allocations`).Scan(&allocated); err != nil || allocated != 10000 {
		t.Fatal(allocated, err)
	}
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/charges/"+charge+"/adjust", "raise", `{"amountMinor":1000,"reason":"extra charge"}`), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/payments/receipt/allocations", "new-spend", fmt.Sprintf(`{"chargeId":%q,"amountMinor":1,"reason":"competing spend"}`, charge)), 409)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/refunds/"+id+"/execute", "execute", `{"version":2,"reference":"executed receipt"}`), 200)
	if err := a.Engine.DB.QueryRow(`SELECT SUM(amount_minor) FROM payment_allocations`).Scan(&allocated); err != nil || allocated != 4000 {
		t.Fatal(allocated, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT amount_minor FROM appointment_advances WHERE state='allocated'`).Scan(&held); err != nil || held != 4000 {
		t.Fatal(held, err)
	}
}
func TestReceptionReadinessDoesNotRequireConsultationCharge(t *testing.T) {
	a, w := financeAppFixture(t)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at,status) VALUES('legacy','child','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','now','waiting')`)
	for _, filter := range []string{"paid", "unpaid"} {
		response := fileJSON(t, a, w, "GET", "/api/v1/staff/reception/day?attendedOnly=true&payment="+filter, "", "")
		fileStatus(t, response, 200)
		rows := fileData(t, response)["rows"].([]any)
		want := 0
		if filter == "unpaid" {
			want = 1
		}
		if len(rows) != want {
			t.Fatal(filter, rows)
		}
		if want > 0 {
			readiness := rows[0].(map[string]any)["readiness"].(map[string]any)
			if readiness["paymentStatus"] != "unpaid" || readiness["payment"] != nil || readiness["reason"] != nil {
				t.Fatal(readiness)
			}
		}
	}
}
func TestMethodFiltersBeforePaginationAndOmitsFinancialDetails(t *testing.T) {
	a, w := financeAppFixture(t)
	execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('later','child','2026-10-06T11:00:00Z','2026-10-06T11:20:00Z','consult','normal','phone',10000,'cashier','now'),('free','child','2026-10-06T12:00:00Z','2026-10-06T12:20:00Z','consult','normal','phone',0,'cashier','now')`)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/later/advance-payments", "hold", `{"paymentId":"receipt","amountMinor":10000,"reason":"later booking"}`), 200)
	report := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", `{"patientId":"child","appointmentId":"later","amountMinor":1000,"channelId":"bank","reference":"pending-covered","transferredAt":"2026-10-06T08:00:00Z"}`)
	fileStatus(t, report, 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "general", `{"patientId":"child","amountMinor":1000,"channelId":"bank","reference":"general","transferredAt":"2026-10-06T08:00:00Z"}`), 200)
	execFixture(t, a, `INSERT INTO appointment_payment_choices(appointment_id,payment_mode) VALUES('later','cash'),('free','cash')`)
	for _, endpoint := range []string{"reception/day", "appointments"} {
		read := func(query string) []any {
			t.Helper()
			response := fileJSON(t, a, w, "GET", "/api/v1/staff/"+endpoint+query, "", "")
			fileStatus(t, response, 200)
			var envelope map[string]any
			if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
				t.Fatal(err)
			}
			if endpoint == "appointments" {
				return envelope["data"].([]any)
			}
			return envelope["data"].(map[string]any)["rows"].([]any)
		}
		first := read("?sort=slot&payment=paid&limit=1")
		second := read("?sort=slot&payment=paid&limit=1&offset=1")
		if len(first) != 1 || len(second) != 1 {
			t.Fatal(endpoint, first, second)
		}
		for _, item := range append(first, second...) {
			row := item.(map[string]any)
			if row["paymentMode"] != "cash" || row["appointmentFunding"] != nil {
				t.Fatal(row)
			}
		}
		if pending := read("?payment=transfer_pending"); len(pending) != 0 {
			t.Fatal("general report inferred", pending)
		}
		if outstanding := read("?payment=unpaid"); len(outstanding) != 1 {
			t.Fatal(outstanding)
		}
	}
	reader := fileActor(t, a, "reader", "staff", []string{"queue.read", "appointments.manage"})
	for _, endpoint := range []string{"reception/day", "appointments?sort=slot"} {
		response := fileJSON(t, a, reader, "GET", "/api/v1/staff/"+endpoint, "", "")
		fileStatus(t, response, 200)
		for _, hidden := range []string{"quotedMinor", "heldMinor", "outstandingMinor", "priceMinor", "chargeId"} {
			if strings.Contains(response.Body.String(), hidden) {
				t.Fatal(endpoint, hidden, response.Body.String())
			}
		}
	}
	fileStatus(t, fileJSON(t, a, w, "GET", "/api/v1/staff/reception/day?preparation=complete", "", ""), 200)
}
func TestAdvanceLinkedTransferCancelledBookingKeepsRealUnallocatedCredit(t *testing.T) {
	a, w := financeAppFixture(t)
	report := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", `{"patientId":"child","appointmentId":"booking","appointmentVersion":1,"amountMinor":10000,"channelId":"bank","reference":"cancel-ref","transferredAt":"2026-10-06T08:00:00Z"}`)
	fileStatus(t, report, 200)
	id := fileData(t, report)["id"].(string)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/cancel", "cancel", `{"version":1,"reason":"cancelled before verification"}`), 200)
	verify := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports/"+id+"/verify", "verify", `{}`)
	fileStatus(t, verify, 200)
	var state string
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT state FROM appointment_transfer_reports WHERE report_id=?`, id).Scan(&state); err != nil || state != "released" {
		t.Fatal(state, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM appointment_advances`).Scan(&count); err != nil || count != 0 {
		t.Fatal(count, err)
	}
	balances := fileJSON(t, a, w, "GET", "/api/v1/staff/payments/"+fileData(t, verify)["paymentId"].(string)+"/allocations", "", "")
	fileStatus(t, balances, 200)
	if fileData(t, balances)["unallocatedMinor"] != float64(10000) {
		t.Fatal(balances.Body.String())
	}
}
func TestAdvanceLinkedReportAnchorAuthorityAndVersionReplay(t *testing.T) {
	a, w := financeAppFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Alias','child','now')`)
	bad := `{"patientId":"alias","appointmentId":"booking","amountMinor":1000,"channelId":"bank","reference":"alias-ref","transferredAt":"2026-10-06T08:00:00Z"}`
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "alias", bad), 400)
	body := `{"patientId":"child","appointmentId":"booking","appointmentVersion":1,"amountMinor":1000,"channelId":"bank","reference":"exact-ref","transferredAt":"2026-10-06T08:00:00Z"}`
	report := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", body)
	fileStatus(t, report, 200)
	id := fileData(t, report)["id"].(string)
	execFixture(t, a, `UPDATE appointments SET version=2`)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", body), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "fresh", strings.ReplaceAll(body, "exact-ref", "stale-ref")), 409)
	verify := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports/"+id+"/verify", "verify", `{}`)
	fileStatus(t, verify, 200)
	execFixture(t, a, `UPDATE users SET permissions='["appointments.manage"]' WHERE id='cashier'`)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", body), 403)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports/"+id+"/verify", "verify", `{}`), 403)
}

func TestAdvanceFundingEventsFollowAdjustmentWithoutAnAdvance(t *testing.T) {
	a, w := financeAppFixture(t)
	visit := fileJSON(t, a, w, "POST", "/api/v1/staff/visits", "arrive", `{"patientId":"child","appointmentId":"booking"}`)
	fileStatus(t, visit, 200)
	seedHistoricalConsultation(t, a)
	execFixture(t, a, `DELETE FROM outbox`)
	var charge string
	if err := a.Engine.DB.QueryRow(`SELECT id FROM charges WHERE appointment_id='booking' AND original_id IS NULL`).Scan(&charge); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/charges/"+charge+"/adjust", "adjust", `{"amountMinor":-1000,"reason":"fee reduction"}`), 200)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='appointment.funding' AND resource='booking'`).Scan(&count); err != nil || count != 1 {
		t.Fatal("appointment invalidation missing", count, err)
	}
}

func TestAdvanceVerificationRollsBackIfOriginalConsultationMissing(t *testing.T) {
	a, w := financeAppFixture(t)
	report := fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", `{"patientId":"child","appointmentId":"booking","amountMinor":10000,"channelId":"bank","reference":"missing-charge","transferredAt":"2026-10-06T08:00:00Z"}`)
	fileStatus(t, report, 200)
	id := fileData(t, report)["id"].(string)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('broken','child','booking','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','now')`)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports/"+id+"/verify", "verify", `{}`), 409)
	var count int
	var status string
	for _, q := range []string{`SELECT COUNT(*) FROM payments WHERE report_id='` + id + `'`, `SELECT COUNT(*) FROM appointment_advances`, `SELECT COUNT(*) FROM commands WHERE command_key='verify'`} {
		if err := a.Engine.DB.QueryRow(q).Scan(&count); err != nil || count != 0 {
			t.Fatal(q, count, err)
		}
	}
	if err := a.Engine.DB.QueryRow(`SELECT status FROM payment_reports WHERE id=?`, id).Scan(&status); err != nil || status != "pending" {
		t.Fatal(status, err)
	}
}
func TestRecordedMethodIgnoresHistoricalPendingTransfer(t *testing.T) {
	a, w := financeAppFixture(t)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/appointments/booking/advance-payments", "hold", `{"paymentId":"receipt","amountMinor":10000,"reason":"advance"}`), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/transfer-reports", "report", `{"patientId":"child","appointmentId":"booking","amountMinor":1000,"channelId":"bank","reference":"pending","transferredAt":"2026-10-06T08:00:00Z"}`), 200)
	fileStatus(t, fileJSON(t, a, w, "POST", "/api/v1/staff/visits", "arrive", `{"patientId":"child","appointmentId":"booking","paymentMode":"cash"}`), 200)
	for _, filter := range []string{"paid", "transfer_pending"} {
		response := fileJSON(t, a, w, "GET", "/api/v1/staff/reception/day?payment="+filter, "", "")
		fileStatus(t, response, 200)
		rows := fileData(t, response)["rows"].([]any)
		if filter == "transfer_pending" {
			if len(rows) != 0 {
				t.Fatal(rows)
			}
			continue
		}
		if len(rows) != 1 {
			t.Fatal(rows)
		}
		r := rows[0].(map[string]any)["readiness"].(map[string]any)
		if r["paymentStatus"] != "paid" || r["hasPendingTransfer"] != nil {
			t.Fatal(r)
		}
	}
	limited := fileActor(t, a, "limited", "staff", []string{"queue.read"})
	response := fileJSON(t, a, limited, "GET", "/api/v1/staff/reception/day", "", "")
	fileStatus(t, response, 200)
	if strings.Contains(response.Body.String(), "chargeId") || strings.Contains(response.Body.String(), "allocatedMinor") {
		t.Fatal(response.Body.String())
	}
}

// Explicitly reconstruct an archived consultation for tests of historical finance APIs.
// Current registration must never create or allocate this ledger.
func seedHistoricalConsultation(t *testing.T, a *App) {
	t.Helper()
	execFixture(t, a, `INSERT INTO charges(id,patient_id,visit_id,appointment_id,description,amount_minor,actor_id,created_at) SELECT 'legacy-charge',patient_id,id,appointment_id,'consultation',10000,'cashier','2026-10-06T09:00:00Z' FROM visits WHERE appointment_id='booking'`)
	ctx := core.WithActor(context.Background(), core.Actor{ID: "cashier", Portal: "staff", Permissions: []string{"*"}})
	tx, err := a.Engine.DB.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var visit string
	if err = tx.QueryRowContext(ctx, "SELECT id FROM visits WHERE appointment_id='booking'").Scan(&visit); err != nil {
		t.Fatal(err)
	}
	if err = clinic.New(a.Engine).ApplyAppointmentAdvancesTx(ctx, tx, "booking", visit); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
}
