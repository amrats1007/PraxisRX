package core

import (
	"reflect"
	"testing"
)

func TestPaymentMethodsCatalogOwnershipCRUDAndChildResources(t *testing.T) {
	if app, ok := ApplicationByID("payment-methods"); !ok || app.Edit != "settings.manage" || app.Delete != "settings.delete" {
		t.Fatal("payment methods missing administration permissions", app, ok)
	}
	if err := ValidateApplicationLevels(map[string]int{"payment-methods": 5}); err != nil {
		t.Fatal(err)
	}
	before := DecodeJSON([]byte(`{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":true}]}]}`))
	if got := SettingsApplications("paymentMethods", nil, before); !reflect.DeepEqual(got, []string{"payment-methods"}) {
		t.Fatal(got)
	}
	if got := SettingsApplications("paymentMethods", before, before); len(got) != 0 {
		t.Fatal("no-op acquires write scope", got)
	}
	for _, tc := range []struct {
		name, raw string
		want      PermissionChanges
	}{
		{"rename child", `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Updated","enabled":false}]}]}`, PermissionChanges{Update: true}},
		{"add child", `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[{"id":"visa","nameAr":"فيزا","nameEn":"Visa","enabled":true},{"id":"master","nameAr":"ماستر","nameEn":"Mastercard","enabled":true}]}]}`, PermissionChanges{Create: true}},
		{"remove child", `{"methods":[{"id":"card","nameAr":"بطاقة","nameEn":"Card","enabled":true,"children":[]}]}`, PermissionChanges{Delete: true}},
		{"clear roots", `{"methods":[]}`, PermissionChanges{Delete: true}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			next := DecodeJSON([]byte(tc.raw))
			if got := JSONChanges(before, next); got != tc.want {
				t.Fatal(got, tc.want)
			}
			if got := SettingsApplications("paymentMethods", before, next); !reflect.DeepEqual(got, []string{"payment-methods"}) {
				t.Fatal(got)
			}
			resources := changedSettingItems("paymentMethods", before, next)
			if !containsPaymentResource(resources, "methods/card") || !containsPaymentResource(resources, "methods/card/children/visa") && tc.name != "add child" {
				t.Fatal("stable child lock omitted", resources)
			}
		})
	}
}

func containsPaymentResource(resources []DataResource, key string) bool {
	for _, resource := range resources {
		if resource.ApplicationID == "payment-methods" && resource.Type == "setting-item" && resource.ID == "paymentMethods" && resource.Key == key {
			return true
		}
	}
	return false
}
