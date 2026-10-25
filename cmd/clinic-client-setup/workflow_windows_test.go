//go:build windows

package main

import "testing"

func TestClientSummaryAndStatusDoNotForceNativeScrollbars(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, field := range clientFieldsFor(lang) {
			if (field.ID == 99 || field.ID == 107) && field.Style&0x200000 != 0 {
				t.Errorf("%s field %d forces native scroll arrows even without overflow", lang, field.ID)
			}
		}
	}
}

func TestClientFreshAutomaticLayoutShowsOnlyRelevantActionsAndFields(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		fields := clientFieldsForState(lang, false, clientActionModel{InstallKey: "install", InstallEnabled: true, NetworkEditable: true})
		seen := map[int]clientField{}
		for _, field := range fields {
			seen[field.ID] = field
		}
		if _, exists := seen[2]; exists {
			t.Fatal("fresh client exposes removal")
		}
		for _, id := range []int{11, 12, 13, 14} {
			if _, exists := seen[id]; exists {
				t.Fatalf("automatic mode exposes manual field %d", id)
			}
		}
		if seen[10].Class != "COMBOBOX" || seen[10].W != 754 || seen[107].H < 100 {
			t.Fatalf("missing human adapter and current-settings summary: %+v", seen)
		}
	}
}

func TestClientManualLayoutKeepsConfigurationAndReceiptActions(t *testing.T) {
	fields := clientFieldsForState("ar", true, clientActionModel{InstallKey: "repair", RemoveVisible: true, RemoveKey: "continueRemoval"})
	seen := map[int]clientField{}
	for _, field := range fields {
		seen[field.ID] = field
	}
	for _, id := range []int{10, 11, 12, 13, 14} {
		if _, ok := seen[id]; !ok {
			t.Fatalf("manual field %d missing", id)
		}
	}
	if seen[1].Key != "repair" || seen[2].Key != "continueRemoval" {
		t.Fatal("actions ignore authenticated lifecycle")
	}
}
