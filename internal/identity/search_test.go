package identity

import "testing"

func TestPatientSearchNormalizesArabicDigitsAndName(t *testing.T) {
	for _, tc := range []struct{ in, want string }{{"أَحْمَد ٠١۲", "احمد 012"}, {"  إِيهاب\tآدم ۹٨٧ ", "ايهاب ادم 987"}, {"ＦＯＯ  Bar", "foo bar"}, {"50% _", "50% _"}} {
		if got := NormalizeSearch(tc.in); got != tc.want {
			t.Errorf("%q => %q, want %q", tc.in, got, tc.want)
		}
	}
}
