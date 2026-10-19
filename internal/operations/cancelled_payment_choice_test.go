package operations

import (
	"fmt"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestCancelledVisitPaymentChoiceSavesWithoutRestoringOrChangingRoomHistory(t *testing.T) {
	for _, entered := range []bool{false, true} {
		t.Run(fmt.Sprint("entered=", entered), func(t *testing.T) {
			h := setup(t)
			v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","paymentMode":"later","chiefComplaint":"Cough","observations":{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"},"temperature":{"value":37,"unit":"°C","measuredAt":"2026-10-06T08:00:00Z"}}}`, "arrive", 200)["data"].(map[string]any)
			id := v["id"].(string)
			version := 1
			if entered {
				h.post("visits/"+id+"/room-entry", `{"version":1}`, "enter", 200)
				h.post("visits/"+id+"/room-exit", `{"version":2,"status":"waiting"}`, "return", 200)
				version = 3
			}
			h.post("visits/"+id+"/cancel", fmt.Sprintf(`{"version":%d,"reason":"Temporary absence"}`, version), "cancel", 200)
			version++
			code, out := registrationCall(t, h, "GET", "reception/visits/"+id+"/preparation", "", "", "queue.manage")
			if code != 200 || out["data"].(map[string]any)["registrationEditable"] != !entered {
				t.Fatal("preparation lost room history guard", code, out)
			}
			var beforeSessions string
			if err := h.db.QueryRow(`SELECT COALESCE(group_concat(id||':'||entered_at||':'||COALESCE(exited_at,'')), '') FROM room_sessions WHERE visit_id=?`, id).Scan(&beforeSessions); err != nil {
				t.Fatal(err)
			}
			actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.manage"}}
			if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			path := "visits/" + id + "/payment-choice"
			body := fmt.Sprintf(`{"version":%d,"paymentMode":"transfer","transferType":"wallet"}`, version)
			for i := 0; i < 2; i++ {
				code, out = bookingCallAs(h, actor, "POST", path, body, "cancelled-method")
				if code != 200 {
					t.Fatal("cancelled method save/replay failed", code, out)
				}
				saved := out["data"].(map[string]any)
				if saved["status"] != "cancelled" || saved["version"] != float64(version+1) || saved["paymentMode"] != "transfer" || saved["transferType"] != "wallet" {
					t.Fatal("method edit lost cancellation or replay changed version", saved)
				}
				for _, field := range protectedVisitFields {
					if _, ok := saved[field]; ok {
						t.Fatal("method-only response exposed clinical data", field)
					}
				}
			}
			code, _ = bookingCallAs(h, actor, "POST", path, body, "stale")
			if code != 409 {
				t.Fatal("stale method was accepted", code)
			}
			code, _ = bookingCallAs(h, actor, "POST", path, fmt.Sprintf(`{"version":%d,"paymentMode":"cash","transferType":"wallet"}`, version+1), "invalid")
			if code != 400 {
				t.Fatal("invalid payment choice was accepted", code)
			}
			var reason, afterSessions, mode, transfer string
			var savedVersion int
			if err := h.db.QueryRow(`SELECT v.cancellation_reason,v.version,c.payment_mode,c.transfer_type FROM visits v JOIN appointment_payment_choices c ON c.appointment_id=v.appointment_id WHERE v.id=?`, id).Scan(&reason, &savedVersion, &mode, &transfer); err != nil || reason != "Temporary absence" || savedVersion != version+1 || mode != "transfer" || transfer != "wallet" {
				t.Fatal("save or rejected retry changed cancellation/payment", reason, savedVersion, mode, transfer, err)
			}
			if err := h.db.QueryRow(`SELECT COALESCE(group_concat(id||':'||entered_at||':'||COALESCE(exited_at,'')), '') FROM room_sessions WHERE visit_id=?`, id).Scan(&afterSessions); err != nil || afterSessions != beforeSessions {
				t.Fatal("method edit changed room history", err)
			}
			code, out = registrationCall(t, h, "GET", "reception/visits/"+id+"/preparation", "", "", "queue.manage")
			if code != 200 || out["data"].(map[string]any)["visit"].(map[string]any)["transferType"] != "wallet" {
				t.Fatal("saved method cannot be read after reopening", code, out)
			}
			for _, table := range []string{"charges", "payments", "payment_reports", "appointment_advances"} {
				var n int
				if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
					t.Fatal("metadata save created finance records", table, n, err)
				}
			}
			if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`); err != nil {
				t.Fatal(err)
			}
			code, _ = bookingCallAs(h, actor, "POST", path, body, "cancelled-method")
			if code != 403 {
				t.Fatal("cached replay bypassed revoked authority", code)
			}
		})
	}
}
