package operations

import "testing"

func TestRegistryContactFieldsAreTypedAndBounded(t *testing.T) {
	h := setup(t)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[{"name":"Parent","relationship":"parent","phone":123}],"contacts":[]}`, "number-phone", 400)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[],"contacts":[{"name":"Contact","phone":"123","relationship":"aunt"}]}`, "short-phone", 400)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[],"contacts":[{"name":"Contact","phone":"+44 1234567890"}]}`, "missing-relation", 400)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","guardians":[],"contacts":[]}`, "missing-phone", 400)
	h.post("patients", `{"name":"Temporary newborn","gender":"unknown","temporary":true,"identityReason":"Family contact not yet established","guardians":[],"contacts":[]}`, "temporary", 200)
	h.post("patients", `{"name":"New child","dob":"2024-01-01","gender":"unknown","phone":"+44 1234567890","guardians":[],"contacts":[{"name":"Contact","phone":"01012345678","relationship":"aunt"}]}`, "valid", 200)
}
