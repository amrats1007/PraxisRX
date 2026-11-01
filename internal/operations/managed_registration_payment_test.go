package operations

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

const managedPaymentCatalog = `{"methods":[{"id":"cash","nameAr":"نقدي","nameEn":"Cash","enabled":true,"children":[]},{"id":"transfer","nameAr":"تحويل","nameEn":"Transfer","enabled":true,"children":[{"id":"instapay","nameAr":"إنستاباي","nameEn":"InstaPay","enabled":true},{"id":"wallet","nameAr":"محفظة إلكترونية","nameEn":"Electronic wallet","enabled":true}]},{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":true},{"id":"disabled-child","nameAr":"معطل","nameEn":"Disabled child","enabled":false}]},{"id":"disabled-root","nameAr":"معطل","nameEn":"Disabled root","enabled":false,"children":[]}]}`

func setManagedPaymentCatalog(t *testing.T, h *harness, raw string) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('paymentMethods',?,'now') ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=version+1`, raw); err != nil {
		t.Fatal(err)
	}
}

func TestManagedRegistrationPaymentChoicesPersistLabelsWithoutLedger(t *testing.T) {
	for _, tc := range []struct{ mode, sub, label string }{{"transfer", "", "Transfer"}, {"card", "", "Card"}, {"card", "visa", "Card — Visa"}} {
		for _, path := range []string{"appointments", "visits"} {
			t.Run(path+"/"+tc.mode+"/"+tc.sub, func(t *testing.T) {
				h := setup(t)
				setManagedPaymentCatalog(t, h, managedPaymentCatalog)
				body := map[string]any{"patientId": "p", "visitType": "consult", "priority": "normal", "paymentMode": tc.mode, "transferType": tc.sub}
				if path == "appointments" {
					body["day"], body["source"] = "2026-10-06", "staff"
				}
				saved := h.post(path, core.JSON(body), "managed", 200)["data"].(map[string]any)
				if saved["paymentMode"] != tc.mode || saved["transferType"] != tc.sub || saved["paymentLabelEn"] != tc.label || saved["paymentLabelAr"] == "" {
					t.Fatal("managed choice or label snapshot missing", saved)
				}
				rows := receptionData(t, h, "", "queue.read")["rows"].([]any)
				if len(rows) != 1 || rows[0].(map[string]any)["paymentLabelEn"] != tc.label {
					t.Fatal("reception lost label snapshot", rows)
				}
				paidRows := receptionData(t, h, "?payment=paid", "queue.read")["rows"].([]any)
				if len(paidRows) != 1 {
					t.Fatal("managed method was not classified as paid", paidRows)
				}
				for _, table := range []string{"charges", "payments", "payment_reports", "appointment_advances", "payment_allocations"} {
					var count int
					if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
						t.Fatal("method registration wrote ledger data", table, count, err)
					}
				}
			})
		}
	}
}

func TestManagedRegistrationPaymentRejectsUnavailableChoiceAtomically(t *testing.T) {
	for _, tc := range []struct{ mode, sub string }{{"unknown", ""}, {"disabled-root", ""}, {"card", "disabled-child"}, {"card", "wallet"}, {"transfer", "visa"}, {"cash", "visa"}, {"later", "visa"}} {
		t.Run(tc.mode+"/"+tc.sub, func(t *testing.T) {
			h := setup(t)
			setManagedPaymentCatalog(t, h, managedPaymentCatalog)
			body := fmt.Sprintf(`{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":"staff","paymentMode":%q,"transferType":%q}`, tc.mode, tc.sub)
			h.post("appointments", body, "invalid", 400)
			var count int
			if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count); err != nil || count != 0 {
				t.Fatal("invalid method left a booking", count, err)
			}
		})
	}
}

func TestManagedRegistrationPaymentRetainsHistoricalChoiceAndLabels(t *testing.T) {
	for _, tc := range []struct{ name, catalog string }{
		{"renamed", strings.Replace(managedPaymentCatalog, `"nameEn":"Card"`, `"nameEn":"Renamed card"`, 1)},
		{"disabled-root", strings.Replace(managedPaymentCatalog, `"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true`, `"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":false`, 1)},
		{"disabled-child", strings.Replace(managedPaymentCatalog, `"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":true`, `"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":false`, 1)},
		{"deleted", `{"methods":[]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setManagedPaymentCatalog(t, h, managedPaymentCatalog)
			body := `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":"staff","paymentMode":"card","transferType":"visa"}`
			saved := h.post("appointments", body, "book", 200)["data"].(map[string]any)
			id := saved["id"].(string)
			setManagedPaymentCatalog(t, h, tc.catalog)
			for i, extra := range []string{"", `,"paymentMode":"card","transferType":"visa"`} {
				update := fmt.Sprintf(`{"version":%d,"day":"2026-10-06","visitType":"consult","priority":"urgent","source":"phone","notes":"Updated"%s}`, i+1, extra)
				code, out := h.call("staff", "PUT", "appointments/"+id, update, fmt.Sprint(i))
				if code != 200 {
					t.Fatal("historical method blocked unrelated edit", code, out)
				}
				row := out["data"].(map[string]any)
				if row["paymentMode"] != "card" || row["transferType"] != "visa" || row["paymentLabelAr"] != saved["paymentLabelAr"] || row["paymentLabelEn"] != "Card — Visa" {
					t.Fatal("historical method snapshot changed", row)
				}
			}
			visit := h.post("visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":3}`, id), "arrive", 200)["data"].(map[string]any)
			if visit["paymentLabelEn"] != "Card — Visa" {
				t.Fatal("attendance replaced historical label", visit)
			}
			visitID := visit["id"].(string)
			updated := h.post("visits/"+visitID+"/payment-choice", `{"version":1,"paymentMode":"card","transferType":"visa"}`, "retain", 200)["data"].(map[string]any)
			if updated["paymentLabelEn"] != "Card — Visa" {
				t.Fatal("method edit replaced historical label", updated)
			}
			updated = h.post("visits/"+visitID+"/payment-choice", `{"version":2,"paymentMode":"later"}`, "unpaid", 200)["data"].(map[string]any)
			if updated["paymentLabelEn"] != "Unpaid" || updated["transferType"] != "" {
				t.Fatal("changed choice retained old label", updated)
			}
			code, out := h.call("staff", "POST", "visits/"+visitID+"/payment-choice", `{"version":3,"paymentMode":"card","transferType":"visa"}`, "new-selection")
			if tc.name == "renamed" {
				if code != 200 || out["data"].(map[string]any)["paymentLabelEn"] != "Renamed card — Visa" {
					t.Fatal("new selection did not snapshot renamed catalog", code, out)
				}
			} else if code != 400 {
				t.Fatal("disabled/deleted historical method could be newly selected", code, out)
			}
		})
	}
}

func TestManagedRegistrationHistoryRetainsBeforeAndAfterLabelSnapshots(t *testing.T) {
	h := setup(t)
	setManagedPaymentCatalog(t, h, managedPaymentCatalog)
	visit := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","paymentMode":"card","transferType":"visa"}`, "arrive", 200)["data"].(map[string]any)
	setManagedPaymentCatalog(t, h, strings.Replace(managedPaymentCatalog, `"nameEn":"Card"`, `"nameEn":"Renamed card"`, 1))
	h.post("visits/"+visit["id"].(string)+"/registration", `{"version":1,"visitType":"consult","priority":"urgent","source":"phone","notes":"Updated","reason":"Review","paymentMode":"later"}`, "edit", 200)
	var raw string
	if err := h.db.QueryRow(`SELECT body FROM registry_history WHERE patient_id='p' AND json_extract(body,'$.action')='visit_registration'`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var history map[string]any
	if err := json.Unmarshal([]byte(raw), &history); err != nil {
		t.Fatal(err)
	}
	before, after := history["before"].(map[string]any), history["after"].(map[string]any)
	if before["paymentLabelEn"] != "Card — Visa" || after["paymentLabelEn"] != "Unpaid" {
		t.Fatal("registration history lost persisted snapshots", history)
	}
}

func TestManagedRegistrationApprovalUsesStaffChoiceAndSnapshot(t *testing.T) {
	h := bookingRequestHarness(t)
	setManagedPaymentCatalog(t, h, managedPaymentCatalog)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	approved := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1,"paymentMode":"card","transferType":"visa"}`, "approve", 200)["data"].(map[string]any)
	appointment := approved["appointment"].(map[string]any)
	if appointment["paymentMode"] != "card" || appointment["transferType"] != "visa" || appointment["paymentLabelEn"] != "Card — Visa" {
		t.Fatal("approved booking lost staff payment choice", approved)
	}
}

func TestManagedRegistrationTimelineUsesHistoricalLabels(t *testing.T) {
	h := setup(t)
	timelineSeed(t, h)
	timelineReceipt(t, h, "labels-book", "s", "appointment.book", "p", "2026-10-05T08:00:00Z", `{"id":"timeline-booking","patientId":"p","paymentMode":"card","transferType":"visa","paymentLabelAr":"بطاقة — فيزا","paymentLabelEn":"Card — Visa","version":1}`)
	timelineReceipt(t, h, "labels-arrive", "s", "visit.arrive", "p", "2026-10-06T08:05:00Z", `{"id":"timeline-visit","patientId":"p","paymentMode":"card","transferType":"visa","paymentLabelAr":"بطاقة — فيزا","paymentLabelEn":"Card — Visa","version":1}`)
	setManagedPaymentCatalog(t, h, `{"methods":[]}`)
	code, events, w := timelineRead(t, h, "?patientId=p", timelineDoctor())
	if code != 200 || len(events) != 2 {
		t.Fatal(code, w.Body.String())
	}
	for _, event := range events {
		details := event["details"].(map[string]any)
		if details["paymentLabelEn"] != "Card — Visa" || details["paymentLabelAr"] != "بطاقة — فيزا" {
			t.Fatal("timeline omitted immutable label snapshot", event)
		}
	}
}

func TestManagedRegistrationTimelinePaymentDiffKeepsSideLabels(t *testing.T) {
	before := map[string]any{"paymentMode": "card", "transferType": "visa", "paymentLabelAr": "بطاقة — فيزا", "paymentLabelEn": "Card — Visa"}
	after := map[string]any{"paymentMode": "later", "transferType": "", "paymentLabelAr": "غير مدفوع", "paymentLabelEn": "Unpaid"}
	changes := timelineChanges(before, after)
	if len(changes) != 2 {
		t.Fatal(changes)
	}
	for _, change := range changes {
		if change.BeforePayment["paymentLabelEn"] != "Card — Visa" || change.AfterPayment["paymentLabelAr"] != "غير مدفوع" {
			t.Fatal(change)
		}
	}
}
