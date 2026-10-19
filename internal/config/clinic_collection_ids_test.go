package config_test

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestClinicCollectionIdentitySeparatesEditingFromReplacement(t *testing.T) {
	raw := json.RawMessage(`{"services":[{"nameAr":"ا","nameEn":"A","enabled":true}],"phones":[{"number":"01000000001","kind":"mobile"}],"retainedMetadata":{"key":"value"}}`)
	canonical, err := config.ClinicCollectionIDs(raw)
	if err != nil {
		t.Fatal(err)
	}
	next := core.DecodeJSON(canonical).(map[string]any)
	next["services"].([]any)[0].(map[string]any)["nameEn"] = "Edited"
	next["phones"].([]any)[0].(map[string]any)["labelAr"] = "هاتف العيادة"
	old, updated, err := config.NormalizeClinicCollectionUpdate(raw, json.RawMessage(core.JSON(next)))
	if err != nil {
		t.Fatal(err)
	}
	if changes := core.JSONChanges(core.DecodeJSON(old), core.DecodeJSON(updated)); changes != (core.PermissionChanges{Update: true}) {
		t.Fatalf("edit classified %+v", changes)
	}
	unchangedOld, unchangedNext, err := config.NormalizeClinicCollectionUpdate(raw, raw)
	if err != nil || string(unchangedOld) != string(unchangedNext) {
		t.Fatalf("legacy roundtrip %s %s %v", unchangedOld, unchangedNext, err)
	}
	replacement := json.RawMessage(`{"services":[{"nameAr":"ب","nameEn":"B","enabled":true}],"phones":[{"number":"01000000001","kind":"mobile"}],"retainedMetadata":{"key":"value"}}`)
	old, updated, err = config.NormalizeClinicCollectionUpdate(raw, replacement)
	if err != nil {
		t.Fatal(err)
	}
	if changes := core.JSONChanges(core.DecodeJSON(old), core.DecodeJSON(updated)); changes != (core.PermissionChanges{Create: true, Delete: true}) {
		t.Fatalf("replacement classified %+v", changes)
	}
}
