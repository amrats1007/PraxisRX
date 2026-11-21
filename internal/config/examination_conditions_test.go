package config

import (
	"encoding/json"
	"testing"
)

func conditionFields(t *testing.T, raw string) []ExaminationField {
	t.Helper()
	var fields []ExaminationField
	if err := json.Unmarshal([]byte(raw), &fields); err != nil {
		t.Fatal(err)
	}
	return fields
}

const conditionChoices = `{"id":"cough","nameAr":"كحة","nameEn":"Cough","type":"radio","enabled":true,"options":[{"id":"yes","nameAr":"نعم","nameEn":"Yes"},{"id":"no","nameAr":"لا","nameEn":"No"}]}`

func TestExaminationFieldConditionsValidateTheirControllingField(t *testing.T) {
	for name, test := range map[string]struct {
		raw   string
		valid bool
	}{
		"choice":             {`[` + conditionChoices + `,{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"cough","values":["yes"]}}]`, true},
		"checked checkbox":   {`[{"id":"fever","nameAr":"حرارة","nameEn":"Fever","type":"checkbox","enabled":true},{"id":"degree","nameAr":"الدرجة","nameEn":"Degree","type":"number","enabled":true,"showWhen":{"fieldId":"fever","values":["checked"]}}]`, true},
		"unchecked checkbox": {`[{"id":"fever","nameAr":"حرارة","nameEn":"Fever","type":"checkbox","enabled":true},{"id":"why","nameAr":"السبب","nameEn":"Why","type":"text","enabled":true,"showWhen":{"fieldId":"fever","values":["unchecked"]}}]`, true},
		"controller later":   {`[{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"cough","values":["yes"]}},` + conditionChoices + `]`, false},
		"self":               {`[{"id":"cough","nameAr":"كحة","nameEn":"Cough","type":"radio","enabled":true,"options":[{"id":"yes","nameAr":"نعم","nameEn":"Yes"}],"showWhen":{"fieldId":"cough","values":["yes"]}}]`, false},
		"unknown field":      {`[` + conditionChoices + `,{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"missing","values":["yes"]}}]`, false},
		"text controller":    {`[{"id":"note","nameAr":"ملاحظة","nameEn":"Note","type":"text","enabled":true},{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"note","values":["x"]}}]`, false},
		"unknown option":     {`[` + conditionChoices + `,{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"cough","values":["maybe"]}}]`, false},
		"no values":          {`[` + conditionChoices + `,{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"cough","values":[]}}]`, false},
		"duplicate values":   {`[` + conditionChoices + `,{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","enabled":true,"showWhen":{"fieldId":"cough","values":["yes","yes"]}}]`, false},
		"checkbox option":    {`[{"id":"fever","nameAr":"حرارة","nameEn":"Fever","type":"checkbox","enabled":true},{"id":"degree","nameAr":"الدرجة","nameEn":"Degree","type":"number","enabled":true,"showWhen":{"fieldId":"fever","values":["checked","unchecked"]}}]`, false},
	} {
		if got := ValidExaminationFields(conditionFields(t, test.raw)); got != test.valid {
			t.Errorf("%s: valid=%v, want %v", name, got, test.valid)
		}
	}
}

func TestExaminationFieldConditionsChainAndFollowDisabledControllers(t *testing.T) {
	fields := conditionFields(t, `[`+conditionChoices+`,
		{"id":"kind","nameAr":"النوع","nameEn":"Kind","type":"multiselect","enabled":true,"options":[{"id":"dry","nameAr":"جافة","nameEn":"Dry"},{"id":"wet","nameAr":"ببلغم","nameEn":"Wet"}],"showWhen":{"fieldId":"cough","values":["yes"]}},
		{"id":"color","nameAr":"لون البلغم","nameEn":"Sputum colour","type":"text","required":true,"enabled":true,"showWhen":{"fieldId":"kind","values":["wet"]}},
		{"id":"other","nameAr":"أخرى","nameEn":"Other","type":"text","enabled":true}]`)
	if !ValidExaminationFields(fields) {
		t.Fatal("chained conditions rejected")
	}
	for name, test := range map[string]struct {
		answers string
		shown   []string
	}{
		"nothing chosen": {`{}`, []string{"cough", "other"}},
		"no cough":       {`{"cough":"no","kind":["wet"]}`, []string{"cough", "other"}},
		"dry cough":      {`{"cough":"yes","kind":["dry"]}`, []string{"cough", "kind", "other"}},
		"wet cough":      {`{"cough":"yes","kind":["dry","wet"]}`, []string{"cough", "kind", "color", "other"}},
	} {
		var answers map[string]any
		json.Unmarshal([]byte(test.answers), &answers)
		visible := VisibleExaminationFields(fields, answers)
		count := 0
		for _, shown := range visible {
			if shown {
				count++
			}
		}
		for _, id := range test.shown {
			if !visible[id] {
				t.Errorf("%s: %s hidden", name, id)
			}
		}
		if count != len(test.shown) {
			t.Errorf("%s: shown %v, want %v", name, visible, test.shown)
		}
	}
	answers := map[string]any{"cough": "no", "kind": []any{"wet"}, "color": "green", "other": "x"}
	RemoveHiddenExaminationAnswers(fields, answers)
	if len(answers) != 2 || answers["cough"] != "no" || answers["other"] != "x" {
		t.Fatal(answers)
	}
	fields[0].Enabled = false
	active := ActiveExaminationFields(fields)
	if len(active) != 1 || active[0].ID != "other" || !ValidExaminationFields(active) {
		t.Fatal(active)
	}
}
