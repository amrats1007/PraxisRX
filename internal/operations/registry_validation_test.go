package operations

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRegistryContactFieldsAreTypedAndBounded(t *testing.T) {
	h := setup(t)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[{"name":"Parent","relationship":"parent","phone":123}],"contacts":[]}`, "number-phone", 400)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[],"contacts":[{"name":"Contact","phone":"123","relationship":"aunt"}]}`, "short-phone", 400)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[],"contacts":[{"name":"Contact","phone":"+44 1234567890"}]}`, "missing-relation", 400)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","guardians":[],"contacts":[]}`, "missing-phone", 400)
	h.post("patients", `{"name":"Temporary newborn","gender":"unknown","temporary":true,"identityReason":"Family contact not yet established","guardians":[],"contacts":[]}`, "temporary", 200)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[],"contacts":[{"name":"Contact","phone":"01012345678","relationship":"aunt"}]}`, "valid", 200)
}

// Phone and contact rejections name what to fix instead of the generic
// "check the required information" fallback.
func TestRegistryPhoneRejectionsExplainTheRule(t *testing.T) {
	h := setup(t)
	for _, tc := range []struct{ name, body, code, ar, en string }{
		{"short-phone", `{"name":"New child","dob":"2024-01-01","gender":"male","phone":"456456","guardians":[],"contacts":[]}`, "invalid_phone",
			"أدخل هاتف المريض: من 8 إلى 15 رقمًا، ويمكن أن يبدأ بعلامة +", "Enter the patient's phone: 8 to 15 digits, optionally starting with +"},
		{"short-contact", `{"name":"New child","dob":"2024-01-01","gender":"male","phone":"01012345678","guardians":[],"contacts":[{"name":"Contact","phone":"123","relationship":"aunt"}]}`, "invalid_contact",
			"أكمل اسم جهة الاتصال وصلتها بالمريض، وأدخل هاتفها من 8 إلى 15 رقمًا إن وُجد", "Complete each contact person's name and relationship; a contact phone must have 8 to 15 digits"},
	} {
		for lang, want := range map[string]string{"ar": tc.ar, "en": tc.en} {
			r := httptest.NewRequest("POST", "/api/v1/staff/patients", strings.NewReader(tc.body))
			r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}))
			r.Header.Set("Idempotency-Key", tc.name+"-"+lang)
			r.Header.Set("Accept-Language", lang)
			w := httptest.NewRecorder()
			h.mux.ServeHTTP(w, r)
			var out struct {
				Error struct{ Code, Message string }
			}
			if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
				t.Fatal(err)
			}
			if w.Code != 400 || out.Error.Code != tc.code || out.Error.Message != want {
				t.Fatal(tc.name, lang, w.Code, w.Body.String())
			}
		}
	}
}
