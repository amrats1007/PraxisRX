package auth

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

const paymentMethodsSettings = `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":true}]}]}`

func TestPaymentMethodsDefaultsAndVersionedRoundTrip(t *testing.T) {
	f := fixture(t)
	reader := f.actor("methods-reader", "staff", []string{"appointments.read"})
	admin := f.actor("methods-admin", "staff", []string{"settings.read", "settings.create", "settings.manage", "settings.delete", "applications.payment-methods.open"})
	initial := data(t, f.request(reader, "GET", "/api/v1/staff/payment-methods", "", ""))
	if len(initial["value"].(map[string]any)["methods"].([]any)) != 2 || initial["version"] != float64(0) {
		t.Fatal(initial)
	}
	var count int
	if err := f.db.QueryRow(`SELECT COUNT(*) FROM settings WHERE key='paymentMethods'`).Scan(&count); err != nil || count != 0 {
		t.Fatal("default read wrote a setting", count, err)
	}
	body := `{"version":0,"value":` + paymentMethodsSettings + `}`
	wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/settings/paymentMethods", "denied", body), 403)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/paymentMethods", "create", body), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/paymentMethods", "create", body), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/paymentMethods", "stale", body), 409)
	saved := data(t, f.request(reader, "GET", "/api/v1/staff/payment-methods", "", ""))
	if core.JSON(saved["value"]) != core.JSON(core.DecodeJSON([]byte(paymentMethodsSettings))) {
		t.Fatal(saved)
	}
	all := data(t, f.request(admin, "GET", "/api/v1/staff/settings", "", ""))
	if core.JSON(all["paymentMethods"]) != core.JSON(saved["value"]) {
		t.Fatal(all)
	}
	seedLegacyApplicationClosure(t, f, "payment-methods")
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/paymentMethods", "no-op", `{"version":1,"value":`+paymentMethodsSettings+`}`), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/paymentMethods", "closed-change", `{"version":1,"value":{"methods":[]}}`), 423)
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/payment-methods", "", ""), 200)
}

func TestPaymentMethodsSettingsCRUDUsesNestedStableIDs(t *testing.T) {
	f := fixture(t)
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('paymentMethods',?,1,'now')`, paymentMethodsSettings); err != nil {
		t.Fatal(err)
	}
	creator := f.actor("method-creator", "staff", []string{"settings.create"})
	editor := f.actor("method-editor", "staff", []string{"settings.manage"})
	remover := f.actor("method-remover", "staff", []string{"settings.delete"})
	childChange := `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Updated Visa","enabled":false}]}]}`
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/paymentMethods", "creator-edit", `{"version":1,"value":`+childChange+`}`), 403)
	wantStatus(t, f.request(remover, "PUT", "/api/v1/staff/settings/paymentMethods", "remover-edit", `{"version":1,"value":`+childChange+`}`), 403)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/paymentMethods", "edit", `{"version":1,"value":`+childChange+`}`), 200)
	childAdded := `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Updated Visa","enabled":false},{"id":"mastercard","nameAr":"ماستر كارد","nameEn":"Mastercard","enabled":true}]}]}`
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/paymentMethods", "editor-create", `{"version":2,"value":`+childAdded+`}`), 403)
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/paymentMethods", "add-child", `{"version":2,"value":`+childAdded+`}`), 200)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/paymentMethods", "editor-delete", `{"version":3,"value":{"methods":[]}}`), 403)
	wantStatus(t, f.request(remover, "PUT", "/api/v1/staff/settings/paymentMethods", "clear", `{"version":3,"value":{"methods":[]}}`), 200)
}

func TestPaymentMethodsSettingsValidationAndContextualReads(t *testing.T) {
	if !validateSetting("paymentMethods", json.RawMessage(paymentMethodsSettings)) || !validateSetting("paymentMethods", json.RawMessage(`{"methods":[]}`)) {
		t.Fatal("valid catalog rejected")
	}
	if validateSetting("paymentMethods", json.RawMessage(`{"methods":[{"id":"later","nameAr":"غير مدفوع","nameEn":"Unpaid","enabled":true}]}`)) {
		t.Fatal("reserved unpaid definition accepted")
	}
	r := httptest.NewRequest("GET", "/api/v1/staff/payment-methods", nil)
	for _, app := range []string{"payment-methods", "patients", "appointments", "visits", "intake", "refunds", "report-visits", "report-finance"} {
		if !managedReadAllowed(core.Actor{ApplicationLevels: map[string]int{app: 1}}, r) {
			t.Fatal("contextual read denied", app)
		}
	}
	if managedReadAllowed(core.Actor{ApplicationLevels: map[string]int{"medications": 5}}, r) {
		t.Fatal("unrelated application admitted")
	}
	if !contextualMetadataRequest("payment-methods") {
		t.Fatal("catalog bypasses application context")
	}
	value := core.DecodeJSON([]byte(paymentMethodsSettings))
	if _, allowed := scopedSetting(core.Actor{ApplicationLevels: map[string]int{"payment-methods": 1}}, "paymentMethods", value); !allowed {
		t.Fatal("administration read authority denied")
	}
	if _, allowed := scopedSetting(core.Actor{ApplicationLevels: map[string]int{"appointments": 5}}, "paymentMethods", value); allowed {
		t.Fatal("operational authority leaked to settings administration")
	}
}

func TestPaymentMethodsChildDataLockBlocksEditsAndDeletion(t *testing.T) {
	f := fixture(t)
	f.actor("methods-owner", "staff", []string{"*"})
	editor := f.actor("methods-editor", "staff", []string{"settings.manage", "settings.delete"})
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('paymentMethods',?,1,'now')`, paymentMethodsSettings); err != nil {
		t.Fatal(err)
	}
	owner := core.Actor{ID: "methods-owner", Portal: "staff", Permissions: []string{"*"}}
	_, err := f.svc.e.SetDataLock(t.Context(), owner, "lock-child", core.DataResource{ApplicationID: "payment-methods", Type: "setting-item", ID: "paymentMethods", Key: "methods/card/children/visa"}, 0, true)
	if err != nil {
		t.Fatal(err)
	}
	renamed := core.DecodeJSON([]byte(paymentMethodsSettings)).(map[string]any)
	renamed["methods"].([]any)[0].(map[string]any)["children"].([]any)[0].(map[string]any)["nameEn"] = "Renamed"
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/paymentMethods", "locked-edit", core.JSON(map[string]any{"version": 1, "value": renamed})), 423)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/paymentMethods", "locked-delete", `{"version":1,"value":{"methods":[]}}`), 423)
}

func TestPaymentMethodsManagedCreatorAndCanonicalClosedNoOp(t *testing.T) {
	f := fixture(t)
	creator := f.actor("managed-method-creator", "staff", []string{})
	if _, err := f.db.Exec(`INSERT INTO account_application_access(user_id,role_id,version) VALUES('managed-method-creator',NULL,1);
INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('managed-method-creator','payment-methods',2);`); err != nil {
		t.Fatal(err)
	}
	body := `{"version":0,"value":{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true}]}}`
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/paymentMethods", "managed-create", body), 200)
	saved := data(t, f.request(creator, "GET", "/api/v1/staff/payment-methods", "", ""))
	value := saved["value"].(map[string]any)
	if children, ok := value["methods"].([]any)[0].(map[string]any)["children"].([]any); !ok || len(children) != 0 {
		t.Fatal("empty children not canonical", value)
	}
	seedLegacyApplicationClosure(t, f, "payment-methods")
	result := data(t, f.request(creator, "PUT", "/api/v1/staff/settings/paymentMethods", "canonical-no-op", core.JSON(map[string]any{"version": 1, "value": value})))
	if result["version"] != float64(1) {
		t.Fatal("no-op changed version", result)
	}
}
