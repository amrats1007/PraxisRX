package auth

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestClinicExistingServiceAndPhoneCanBeEditedWithoutCreateOrDelete(t *testing.T) {
	f := fixture(t)
	editor := f.actor("clinic-editor", "staff", []string{"settings.manage"})
	raw := `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"اطفال","specialtyEn":"Pediatrics","address":"Address","addressEn":"Address","phone":"01000000001","phones":[{"number":"01000000001","kind":"mobile","labelAr":"العيادة"}],"services":[{"nameAr":"خدمة","nameEn":"Service","enabled":true}],"legacyMetadata":{"preserved":true}}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinic',?,1,?)`, raw, core.Now()); err != nil {
		t.Fatal(err)
	}
	read := f.request(editor, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	clinic := data(t, read)["clinic"].(map[string]any)
	service := clinic["services"].([]any)[0].(map[string]any)
	phone := clinic["phones"].([]any)[0].(map[string]any)
	if service["id"] == nil || phone["id"] == nil {
		t.Fatal(clinic)
	}
	service["nameEn"] = "Edited service"
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/clinic", "edit-service", core.JSON(map[string]any{"version": 1, "section": "services", "value": map[string]any{"services": []any{service}}})), 200)
	phone["labelAr"] = "رقم العيادة"
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/clinic", "edit-phone", core.JSON(map[string]any{"version": 2, "section": "contact", "value": map[string]any{"address": "Address", "addressEn": "Address", "phone": "01000000001", "phones": []any{phone}}})), 200)
}

func TestDeletingFirstClinicContactDoesNotRequireEditingItsMirror(t *testing.T) {
	changes := clinicPermissionChanges([]byte(`{"phone":"1","phones":[{"id":"a","number":"1"},{"id":"b","number":"2"}],"email":"a@example.com","emails":["a@example.com","b@example.com"]}`), []byte(`{"phone":"2","phones":[{"id":"b","number":"2"}],"email":"b@example.com","emails":["b@example.com"]}`))
	if changes != (core.PermissionChanges{Delete: true}) {
		t.Fatalf("derived mirrors require unrelated rights: %+v", changes)
	}
}
