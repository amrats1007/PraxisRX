package core

import (
	"reflect"
	"testing"
)

func TestRegistrationPolicyOwnsIndependentSetting(t *testing.T) {
	if _, ok := ApplicationByID("registration-policy"); !ok {
		t.Fatal("standalone application missing")
	}
	if got := SettingsApplications("registrationPolicy", nil, map[string]any{"disableBooking": true}); !reflect.DeepEqual(got, []string{"registration-policy"}) {
		t.Fatal(got)
	}
	if got := SettingsApplications("registrationSources", nil, map[string]any{"defaultBooking": "staff"}); !reflect.DeepEqual(got, []string{"registration-sources"}) {
		t.Fatal(got)
	}
}
