package operations

import (
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRegistrationPaymentChoicePersistsWithoutCollection(t *testing.T) {
	for _, mode := range []string{"later", "cash", "instapay", "wallet"} {
		for _, arrival := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/arrival=%t", mode, arrival), func(t *testing.T) {
				h := setup(t)
				choice := map[string]any{"paymentMode": mode}
				if mode == "instapay" || mode == "wallet" {
					choice["paymentMode"], choice["transferType"] = "transfer", mode
				}
				body := map[string]any{"patientId": "p", "visitType": "consult", "priority": "normal", "source": "staff"}
				path := "appointments"
				if arrival {
					path = "visits"
					delete(body, "source")
				} else {
					body["day"] = "2026-10-06"
				}
				for key, value := range choice {
					body[key] = value
				}
				result := h.post(path, core.JSON(body), "save", 200)["data"].(map[string]any)
				if result["paymentMode"] != choice["paymentMode"] || (choice["transferType"] != nil && result["transferType"] != choice["transferType"]) {
					t.Fatal("payment choice was not returned", result)
				}
				// An exact retry returns the same registration without a second record.
				replay := h.post(path, core.JSON(body), "save", 200)["data"].(map[string]any)
				if replay["id"] != result["id"] || replay["paymentMode"] != result["paymentMode"] {
					t.Fatal("registration replay changed its payment choice", replay)
				}
				var count int
				for _, table := range []string{"charges", "payments", "payment_reports", "appointment_advances"} {
					if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
						t.Fatal("method-only registration created collection data", table, count, err)
					}
				}
				if !arrival {
					code, out := h.call("staff", "GET", "appointments?day=2026-10-06&status=scheduled", "", "")
					if code != 200 || out["data"].([]any)[0].(map[string]any)["paymentMode"] != choice["paymentMode"] {
						t.Fatal("booking list lost payment choice", code, out)
					}
					visit := h.post("visits", core.JSON(map[string]any{"patientId": "p", "appointmentId": result["id"], "appointmentVersion": 1}), "arrive", 200)["data"].(map[string]any)
					if visit["paymentMode"] != choice["paymentMode"] {
						t.Fatal("attendance lost booking payment choice", visit)
					}
					if err := h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&count); err != nil || count != 0 {
						t.Fatal("attendance created a charge", count, err)
					}
				}
				rows := receptionData(t, h, "?attendedOnly=true", "queue.read")["rows"].([]any)
				if rows[0].(map[string]any)["paymentMode"] != choice["paymentMode"] {
					t.Fatal("queue lost registration payment choice", rows)
				}
			})
		}
	}
}

func TestMethodOnlyVisitCanEnterWithoutPaymentOrCharge(t *testing.T) {
	for _, mode := range []string{"later", "cash", "transfer"} {
		t.Run(mode, func(t *testing.T) {
			h := setup(t)
			body := map[string]any{"patientId": "p", "visitType": "consult", "priority": "normal", "paymentMode": mode, "chiefComplaint": "Cough", "observations": map[string]any{
				"weight":      Measurement{Value: 12, Unit: "kg", MeasuredAt: "2026-10-06T08:00:00Z"},
				"temperature": Measurement{Value: 37, Unit: "°C", MeasuredAt: "2026-10-06T08:00:00Z"},
			}}
			if mode == "transfer" {
				body["transferType"] = "wallet"
			}
			v := h.post("visits", core.JSON(body), "arrive", 200)["data"].(map[string]any)
			id := v["id"].(string)
			// No ledger row is required, including for historical visits without one.
			if _, err := h.db.Exec("DELETE FROM charges WHERE visit_id=?", id); err != nil {
				t.Fatal(err)
			}
			h.post("visits/"+id+"/room-entry", `{"version":1}`, "enter", 200)
		})
	}
}

func TestVisitPaymentMethodUpdateIsMetadataWithVersionAndAuthority(t *testing.T) {
	h := setup(t)
	v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","paymentMode":"later"}`, "arrive", 200)["data"].(map[string]any)
	id := v["id"].(string)
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.manage"}}
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	path, body := "visits/"+id+"/payment-choice", `{"version":1,"paymentMode":"transfer","transferType":"wallet"}`
	for i := 0; i < 2; i++ {
		code, out := bookingCallAs(h, actor, "POST", path, body, "method")
		if code != 200 || out["data"].(map[string]any)["transferType"] != "wallet" {
			t.Fatal("method save/replay failed", code, out)
		}
		for _, field := range protectedVisitFields {
			if _, ok := out["data"].(map[string]any)[field]; ok {
				t.Fatal("method-only staff received clinical data", field, out)
			}
		}
	}
	code, _ := bookingCallAs(h, actor, "POST", path, `{"version":1,"paymentMode":"cash"}`, "stale")
	if code != 409 {
		t.Fatal("stale method overwrote visit", code)
	}
	code, _ = bookingCallAs(h, actor, "POST", path, `{"version":2,"paymentMode":"cash","transferType":"wallet"}`, "invalid")
	if code != 400 {
		t.Fatal("invalid method accepted", code)
	}
	if _, err := h.db.Exec("UPDATE visits SET status='post_consultation' WHERE id=?", id); err != nil {
		t.Fatal(err)
	}
	code, out := bookingCallAs(h, actor, "POST", path, `{"version":2,"paymentMode":"cash"}`, "after-exit")
	if code != 200 || out["data"].(map[string]any)["transferType"] != "" {
		t.Fatal("method cannot be recorded after exit", code, out)
	}
	code, out = registrationCall(t, h, "GET", "reception/visits/"+id+"/preparation", "", "", "queue.manage")
	if code != 200 || out["data"].(map[string]any)["visit"].(map[string]any)["paymentMode"] != "cash" {
		t.Fatal("post-consultation method cannot be reviewed", code, out)
	}
	for _, table := range []string{"charges", "payments", "payment_reports", "appointment_advances"} {
		var n int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
			t.Fatal("method save created finance data", table, n, err)
		}
	}
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, _ = bookingCallAs(h, actor, "POST", path, body, "method")
	if code != 403 {
		t.Fatal("replay bypassed revoked authority", code)
	}
}

func TestVisitRegistrationSavesPaymentChoiceAtomically(t *testing.T) {
	for _, choice := range []struct {
		name, mode, transfer string
	}{
		{"omitted", "", ""},
		{"cash", "cash", ""},
		{"unpaid", "later", ""},
		{"instapay", "transfer", "instapay"},
		{"wallet", "transfer", "wallet"},
	} {
		t.Run(choice.name, func(t *testing.T) {
			h := setup(t)
			v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","paymentMode":"transfer","transferType":"wallet"}`, "arrive", 200)["data"].(map[string]any)
			id := v["id"].(string)
			actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.manage"}}
			if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			body := map[string]any{"version": 1, "visitType": "consult", "priority": "urgent", "source": "phone", "notes": "Updated notes", "reason": "Reception review"}
			wantMode, wantTransfer := choice.mode, choice.transfer
			if choice.mode == "" {
				wantMode, wantTransfer = "transfer", "wallet"
			} else {
				body["paymentMode"] = choice.mode
				if choice.transfer != "" {
					body["transferType"] = choice.transfer
				}
			}
			for i := 0; i < 2; i++ {
				code, out := bookingCallAs(h, actor, "POST", "visits/"+id+"/registration", core.JSON(body), "edit")
				if code != 200 {
					t.Fatal("combined edit failed", code, out)
				}
				saved := out["data"].(map[string]any)
				if saved["paymentMode"] != wantMode || saved["transferType"] != wantTransfer || saved["priority"] != "urgent" || saved["version"] != float64(2) {
					t.Fatal("edit did not save one consistent version", saved)
				}
				assertReceptionMutationProjected(t, out)
			}
			var source, notes string
			if err := h.db.QueryRow("SELECT source,notes FROM visit_registration WHERE visit_id=?", id).Scan(&source, &notes); err != nil || source != "phone" || notes != "Updated notes" {
				t.Fatal("registration fields were not saved", source, notes, err)
			}
			for _, table := range []string{"charges", "payments", "payment_reports", "appointment_advances"} {
				var n int
				if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
					t.Fatal("combined edit created collection data", table, n, err)
				}
			}
			body["version"], body["paymentMode"] = 1, "later"
			delete(body, "transferType")
			code, out := bookingCallAs(h, actor, "POST", "visits/"+id+"/registration", core.JSON(body), "stale")
			if code != 409 {
				t.Fatal("stale combined edit was accepted", code, out)
			}
		})
	}
}

func TestVisitRegistrationRejectsInvalidPaymentWithoutChangingDetails(t *testing.T) {
	for _, extra := range []string{`"paymentMode":"card"`, `"paymentMode":"transfer"`, `"paymentMode":"cash","transferType":"wallet"`, `"transferType":"wallet"`} {
		t.Run(extra, func(t *testing.T) {
			h := setup(t)
			v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","paymentMode":"cash"}`, "arrive", 200)["data"].(map[string]any)
			id := v["id"].(string)
			body := `{"version":1,"visitType":"consult","priority":"urgent","source":"phone","notes":"Must not save","reason":"Review",` + extra + `}`
			h.post("visits/"+id+"/registration", body, "invalid", 400)
			var priority, mode string
			var version int
			if err := h.db.QueryRow(`SELECT v.priority,v.version,c.payment_mode FROM visits v JOIN appointment_payment_choices c ON c.appointment_id=v.appointment_id WHERE v.id=?`, id).Scan(&priority, &version, &mode); err != nil || priority != "normal" || version != 1 || mode != "cash" {
				t.Fatal("invalid payment changed visit details", priority, version, mode, err)
			}
		})
	}
}

func TestPreparationReportsVisitRegistrationEditability(t *testing.T) {
	for _, state := range []struct {
		status  string
		entered bool
	}{
		{"waiting", false},
		{"waiting", true},
		{"in_room", true},
		{"post_consultation", true},
	} {
		t.Run(fmt.Sprintf("%s/entered=%t", state.status, state.entered), func(t *testing.T) {
			h := setup(t)
			v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "arrive", 200)["data"].(map[string]any)
			id := v["id"].(string)
			if _, err := h.db.Exec("UPDATE visits SET status=? WHERE id=?", state.status, id); err != nil {
				t.Fatal(err)
			}
			if state.entered {
				if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('entry',?,'2026-10-06T08:00:00Z','s')`, id); err != nil {
					t.Fatal(err)
				}
			}
			code, out := registrationCall(t, h, "GET", "reception/visits/"+id+"/preparation", "", "", "queue.manage")
			if code != 200 || out["data"].(map[string]any)["registrationEditable"] != !state.entered {
				t.Fatal("registration editability disagrees with room history", code, out)
			}
		})
	}
}

func TestRegistrationPaymentChoiceUpdatePreservesOmittedChoice(t *testing.T) {
	h := setup(t)
	body := strings.TrimSuffix(complaintBookingBody, "}") + `,"paymentMode":"transfer","transferType":"wallet"}`
	id := h.post("appointments", body, "book", 200)["data"].(map[string]any)["id"].(string)
	for i, extra := range []string{"", `,"paymentMode":"cash"`, `,"paymentMode":"later"`} {
		want := []string{"transfer", "cash", "later"}[i]
		update := strings.TrimSuffix(updateBody(i+1, "2026-10-06T14:00:00+03:00"), "}") + extra + "}"
		code, out := h.call("staff", "PUT", "appointments/"+id, update, fmt.Sprint(i))
		if code != 200 || out["data"].(map[string]any)["paymentMode"] != want {
			t.Fatal("booking payment method update failed", code, out)
		}
		if i > 0 && out["data"].(map[string]any)["transferType"] != "" {
			t.Fatal("changing method retained an old transfer subtype", out)
		}
	}
}

func TestRegistrationPaymentChoiceRejectsInvalidValuesAtomically(t *testing.T) {
	for _, extra := range []string{`"paymentMode":"card"`, `"paymentMode":"transfer"`, `"paymentMode":"cash","transferType":"wallet"`, `"transferType":"wallet"`, `"paymentMode":"transfer","transferType":"bank"`} {
		t.Run(extra, func(t *testing.T) {
			h := setup(t)
			body := `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":"staff",` + extra + `}`
			h.post("appointments", body, "invalid", 400)
			var count int
			if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count); err != nil || count != 0 {
				t.Fatal("invalid choice left a booking behind", count, err)
			}
		})
	}
}

func TestRegistrationPaymentChoiceNeedsRegistrationRightsNotCollectionRights(t *testing.T) {
	h := setup(t)
	actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"appointments.create", "queue.manage", "visits.create"}}
	if _, err := h.db.Exec(`UPDATE users SET permissions=? WHERE id='s'`, core.JSON(actor.Permissions)); err != nil {
		t.Fatal(err)
	}
	body := `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":"staff","paymentMode":"transfer","transferType":"wallet"}`
	code, out := bookingCallAs(h, actor, "POST", "appointments", body, "book")
	if code != 200 || out["data"].(map[string]any)["paymentMode"] != "transfer" {
		t.Fatal("registration staff cannot record the method", code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	code, out = bookingCallAs(h, actor, "POST", "visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "arrive")
	if code != 200 || out["data"].(map[string]any)["transferType"] != "wallet" {
		t.Fatal("attendance did not retain the recorded method", code, out)
	}
}

func TestGuardianBookingStillRequiresReviewWithPaymentChoice(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal","source":"guardian","paymentMode":"cash"}`
	code, out := h.call("guardian", "POST", "appointments", body, "guardian")
	if code != 409 || out["error"].(map[string]any)["code"] != "booking_review_required" {
		t.Fatal("payment choice bypassed guardian booking review", code, out)
	}
	var count int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count); err != nil || count != 0 {
		t.Fatal("rejected guardian metadata left a reservation", count, err)
	}
}
