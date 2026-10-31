package auth

import (
	"encoding/json"
	"testing"
)

func TestRemovedBusinessSettingsCannotBeConfigured(t *testing.T) {
	for key, body := range map[string]string{
		"paymentChannels": `[{"id":"bank","type":"bank","label":"Bank","account":"123","beneficiary":"Clinic","enabled":true}]`,
		"refundPolicy":    `{"requireSeparateApprover":false,"instructions":"old"}`,
		"stock":           `{"nearExpiryDays":30}`,
	} {
		if validateSetting(key, json.RawMessage(body)) {
			t.Errorf("removed business setting %s can still be configured", key)
		}
	}
}
