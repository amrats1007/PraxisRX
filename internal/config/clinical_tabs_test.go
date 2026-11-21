package config

import (
	"encoding/json"
	"testing"
)

func TestClinicalTabsValidation(t *testing.T) {
	field := `[{"id":"a","nameAr":"أ","nameEn":"A","type":"text","enabled":true}]`
	for name, tc := range map[string]struct {
		raw   string
		valid bool
	}{
		"renamed builtin":        {`{"tabs":[{"id":"diagnosis","enabled":true,"nameAr":"التشخيص النهائي","nameEn":"Final diagnosis","icon":"brain"}]}`, true},
		"custom with default":    {`{"defaultTab":"custom-abcd","tabs":[{"id":"custom-abcd","custom":true,"enabled":true,"nameAr":"ج","nameEn":"C","fields":` + field + `}]}`, true},
		"unknown builtin":        {`{"tabs":[{"id":"billing","enabled":true}]}`, false},
		"duplicate":              {`{"tabs":[{"id":"growth","enabled":true},{"id":"growth","enabled":false}]}`, false},
		"unknown icon":           {`{"tabs":[{"id":"growth","enabled":true,"icon":"rocket"}]}`, false},
		"custom without fields":  {`{"tabs":[{"id":"custom-abcd","custom":true,"enabled":true,"nameAr":"ج","nameEn":"C"}]}`, false},
		"custom without name":    {`{"tabs":[{"id":"custom-abcd","custom":true,"enabled":true,"nameAr":"","nameEn":"C","fields":` + field + `}]}`, false},
		"custom bad id":          {`{"tabs":[{"id":"Custom-AB","custom":true,"enabled":true,"nameAr":"ج","nameEn":"C","fields":` + field + `}]}`, false},
		"builtin with fields":    {`{"tabs":[{"id":"growth","enabled":true,"fields":` + field + `}]}`, false},
		"hidden default":         {`{"defaultTab":"growth","tabs":[{"id":"growth","enabled":false}]}`, false},
		"unlisted default":       {`{"defaultTab":"followup","tabs":[]}`, true},
		"untrimmed name":         {`{"tabs":[{"id":"growth","enabled":true,"nameAr":" النمو"}]}`, false},
	} {
		var tabs ClinicalTabs
		if err := json.Unmarshal([]byte(tc.raw), &tabs); err != nil {
			t.Fatal(name, err)
		}
		if tabs.Valid() != tc.valid {
			t.Errorf("%s: expected valid=%v", name, tc.valid)
		}
	}
	all := ClinicalTabs{Tabs: []ClinicalTab{}}
	for _, id := range BuiltinClinicalTabs {
		all.Tabs = append(all.Tabs, ClinicalTab{ID: id})
	}
	if all.Valid() {
		t.Fatal("every tab hidden must be rejected")
	}
}
