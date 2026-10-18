package auth

import (
	"encoding/json"
	"strings"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

// Section writes contain only the fields owned by the active clinic tab.
// Other saved fields, including legacy metadata, are retained transactionally.
func clinicSectionPatch(section string, raw json.RawMessage) (map[string]json.RawMessage, bool) {
	owned := map[string][]string{
		"identity": {"nameAr", "nameEn", "specialtyAr", "specialtyEn", "sloganAr", "sloganEn", "physicianNameAr", "physicianNameEn", "logo"},
		"contact":  {"address", "addressEn", "phone", "phones", "mapsUrl", "email", "emails"},
		"services": {"services"},
	}
	fields, ok := owned[section]
	if !ok {
		return nil, false
	}
	var patch map[string]json.RawMessage
	var clinic config.Clinic
	if !strictSetting(raw, &patch) || len(patch) == 0 || !strictSetting(raw, &clinic) {
		return nil, false
	}
	for name := range patch {
		allowed := false
		for _, field := range fields {
			if field == name {
				allowed = true
				break
			}
		}
		if !allowed {
			return nil, false
		}
	}
	switch section {
	case "identity":
		if clinic.ValidateIdentity() != nil {
			return nil, false
		}
	case "contact":
		if clinic.ValidateContact() != nil {
			return nil, false
		}
		if len(clinic.Phones) > 0 {
			patch["phone"] = json.RawMessage(core.JSON(strings.TrimSpace(clinic.Phones[0].Number)))
		}
		if _, present := patch["emails"]; present {
			clinic.NormalizeEmails()
			patch["email"] = json.RawMessage(core.JSON(clinic.Email))
			if clinic.Emails == nil {
				clinic.Emails = []string{}
			}
			patch["emails"] = json.RawMessage(core.JSON(clinic.Emails))
		}
	}
	return patch, true
}

func mergeClinicSection(previous string, patch map[string]json.RawMessage) (json.RawMessage, error) {
	stored := map[string]json.RawMessage{}
	if previous != "" && (json.Unmarshal([]byte(previous), &stored) != nil || stored == nil) {
		return nil, core.E("invalid_configuration", 409)
	}
	for name, value := range patch {
		stored[name] = value
	}
	return json.Marshal(stored)
}
