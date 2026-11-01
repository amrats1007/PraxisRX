package config

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

func TestPaymentMethodsResolveOptionalChildrenAndInactiveEntries(t *testing.T) {
	catalog := DefaultPaymentMethods()
	for _, choice := range []struct {
		mode, sub string
		ok        bool
	}{
		{"cash", "", true}, {"transfer", "", true}, {"transfer", "instapay", true},
		{"later", "", true}, {"cash", "instapay", false}, {"transfer", "missing", false}, {"missing", "", false}, {"later", "wallet", false},
	} {
		ar, en, ok := catalog.Resolve(choice.mode, choice.sub, true)
		if ok != choice.ok || ok && (ar == "" || en == "") {
			t.Fatalf("%+v: %q %q %v", choice, ar, en, ok)
		}
	}
	catalog.Methods[1].Children[0].Enabled = false
	if _, _, ok := catalog.Resolve("transfer", "instapay", true); ok {
		t.Fatal("disabled child accepted")
	}
	if _, _, ok := catalog.Resolve("transfer", "instapay", false); !ok {
		t.Fatal("historical disabled child rejected")
	}
	catalog.Methods[1].Enabled = false
	if _, _, ok := catalog.Resolve("transfer", "", true); ok {
		t.Fatal("disabled root accepted")
	}
	if _, _, ok := catalog.Resolve("transfer", "wallet", true); ok {
		t.Fatal("disabled root's child accepted")
	}
	if _, _, ok := catalog.Resolve("transfer", "wallet", false); !ok {
		t.Fatal("historical disabled root rejected")
	}
	for mode, want := range map[string]bool{"": false, "later": false, "cash": true, "custom-card": true} {
		if IsPaidRegistrationChoice(mode) != want {
			t.Fatal(mode)
		}
	}
}

func TestPaymentMethodsStrictValidation(t *testing.T) {
	valid := `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":true}]}]}`
	if _, err := ParsePaymentMethods(json.RawMessage(valid)); err != nil {
		t.Fatal(err)
	}
	if _, err := ParsePaymentMethods(json.RawMessage(`{"methods":[]}`)); err != nil {
		t.Fatal("empty catalog", err)
	}
	for _, raw := range []string{
		`null`, `{}`, `{"methods":null}`, valid + ` {}`, strings.Replace(valid, `"card"`, `"later"`, 1),
		strings.Replace(valid, `"visa"`, `"card"`, 1), strings.Replace(valid, `"visa"`, `"later"`, 1),
		strings.Replace(valid, `"card"`, `"bad id"`, 1), strings.Replace(valid, `"card"`, `"بطاقة"`, 1),
		strings.Replace(valid, `"Card"`, `" Card "`, 1), strings.Replace(valid, `"Card"`, `""`, 1),
		strings.Replace(valid, `"Card"`, `"`+strings.Repeat("a", 101)+`"`, 1),
		strings.Replace(valid, `"methods":`, `"unexpected":true,"methods":`, 1),
		strings.Replace(valid, `"id":"visa"`, `"children":[],"id":"visa"`, 1),
	} {
		if _, err := ParsePaymentMethods(json.RawMessage(raw)); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
}

func TestPaymentMethodsCatalogLimits(t *testing.T) {
	catalog := PaymentMethods{Methods: []PaymentMethod{}}
	for i := 0; i < 101; i++ {
		catalog.Methods = append(catalog.Methods, PaymentMethod{ID: fmt.Sprintf("p%d", i), NameAr: "اسم", NameEn: "Name"})
	}
	raw, _ := json.Marshal(catalog)
	if _, err := ParsePaymentMethods(raw); err == nil {
		t.Fatal("more than 100 parents accepted")
	}
	boundary, _ := json.Marshal(PaymentMethods{Methods: catalog.Methods[:100]})
	if _, err := ParsePaymentMethods(boundary); err != nil {
		t.Fatal("100 parents rejected", err)
	}
	catalog.Methods = catalog.Methods[:1]
	for i := 0; i < 500; i++ {
		catalog.Methods[0].Children = append(catalog.Methods[0].Children, PaymentSubmethod{ID: fmt.Sprintf("c%d", i), NameAr: "اسم", NameEn: "Name"})
	}
	raw, _ = json.Marshal(catalog)
	if _, err := ParsePaymentMethods(raw); err == nil {
		t.Fatal("more than 500 entries accepted")
	}
	catalog.Methods[0].Children = catalog.Methods[0].Children[:499]
	boundary, _ = json.Marshal(catalog)
	if _, err := ParsePaymentMethods(boundary); err != nil {
		t.Fatal("500 total entries rejected", err)
	}
}
