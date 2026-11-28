package identity

import (
	"reflect"
	"testing"
)

func TestPhoneDigitsTreatsLocalNumbersAsEgyptian(t *testing.T) {
	for _, tc := range []struct{ in, want string }{
		{"+20 1012345678", "201012345678"},
		{"+201012345678", "201012345678"},
		{"01012345678", "201012345678"},
		{"010 1234 5678", "201012345678"},
		{"00201012345678", "201012345678"},
		{"٠١٠١٢٣٤٥٦٧٨", "201012345678"},
		{"+966 501234567", "966501234567"},
		{"", ""},
		{"call me", ""},
		{"12+34", ""},
	} {
		if got := PhoneDigits(tc.in); got != tc.want {
			t.Errorf("PhoneDigits(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestPhoneFormsIncludeLocalSpellingOnlyForDefaultCountry(t *testing.T) {
	if got, want := PhoneForms("+20 1012345678"), []string{"+201012345678", "00201012345678", "01012345678"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("Egypt forms = %q, want %q", got, want)
	}
	if got, want := PhoneForms("+966 501234567"), []string{"+966501234567", "00966501234567"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("Saudi forms = %q, want %q", got, want)
	}
	if got := PhoneForms(""); got != nil {
		t.Fatalf("empty forms = %q", got)
	}
}
