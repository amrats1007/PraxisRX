package operations

import "testing"

func TestRetiredPaymentSettingsAreNotProjected(t *testing.T) {
	h := setup(t)
	for _, key := range []string{"paymentChannels", "refundPolicy", "stock"} {
		if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES(?,'invalid retired value','now')`, key); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "GET", "workflow-settings", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	settings := out["data"].(map[string]any)
	for _, key := range []string{"paymentChannels", "refundPolicy", "stock"} {
		if _, exists := settings[key]; exists {
			t.Errorf("retired setting projected: %s", key)
		}
	}
	code, out = h.call("guardian", "GET", "payment-channels", "", "")
	if code != 404 {
		t.Fatal("retired guardian channel route", code, out)
	}
}
