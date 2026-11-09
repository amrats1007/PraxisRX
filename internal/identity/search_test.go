package identity

import "testing"

func TestPatientSearchNormalizesArabicDigitsAndName(t *testing.T) {
	for _, tc := range []struct{ in, want string }{{"أَحْمَد ٠١۲", "احمد 012"}, {"  إِيهاب\tآدم ۹٨٧ ", "ايهاب ادم 987"}, {"ＦＯＯ  Bar", "foo bar"}, {"50% _", "50% _"}} {
		if got := NormalizeSearch(tc.in); got != tc.want {
			t.Errorf("%q => %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestTrigramQueryQuotesOperatorsAndUsesUnicodeCharacters(t *testing.T) {
	if _, ok := SearchTrigramQuery("اح"); ok {
		t.Fatal("short term must preserve substring fallback")
	}
	if got, ok := SearchTrigramQuery("احمد"); !ok || got != `"احم" AND "حمد"` {
		t.Fatal(got, ok)
	}
	if got, ok := SearchTrigramQuery(`a"b`); !ok || got != `"a""b"` {
		t.Fatal("FTS operator escaping", got)
	}
	if _, ok := SearchTrigramQuery("abc\x00def"); ok {
		t.Fatal("NUL must use exact fallback")
	}
}
