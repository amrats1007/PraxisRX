package core

import (
	_ "embed"
	"encoding/json"
	"strings"
)

// The same definitions are consumed by the frontend and its build-time registry
// check. Adding an administration app cannot silently leave role management out
// of sync with the actual application registry.
//
//go:embed application_manifest.json
var applicationManifest []byte

type applicationDefinition struct {
	ID               string `json:"id"`
	NameAr           string `json:"nameAr"`
	NameEn           string `json:"nameEn"`
	Edit             string `json:"edit"`
	Delete           string `json:"delete"`
	ReadOnly         bool   `json:"readOnly"`
	AdministrationID string `json:"administrationId"`
}

var applicationDefinitions = func() []applicationDefinition {
	var definitions []applicationDefinition
	if err := json.Unmarshal(applicationManifest, &definitions); err != nil {
		panic(err)
	}
	return definitions
}()

func IsCurrentApplication(id string) bool {
	for _, definition := range applicationDefinitions {
		if definition.ID == id {
			return true
		}
	}
	return false
}

func RetiredBusinessPermission(permission string) bool {
	return strings.HasPrefix(permission, "chat.") || RetiredOpenPermission(permission) || strings.HasPrefix(permission, "stock.") || permission == "payments.verify" || permission == "vaccinations.administer"
}

func RetiredOpenPermission(permission string) bool {
	return strings.HasPrefix(permission, "applications.") && strings.HasSuffix(permission, ".open")
}

func RetiredBusinessCommand(action string) bool {
	switch action {
	case "application.close", "application.open", "data.close", "data.open", "record.vaccination_recommendation":
		return true
	}
	return strings.HasPrefix(action, "chat.") || strings.HasPrefix(action, "stock.") || strings.HasPrefix(action, "transfer.") || action == "vaccine.administer"
}
