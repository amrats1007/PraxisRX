package measurements

import (
	"encoding/json"
	"testing"
)

func TestSystemCatalogUpgradePreservesCustomFieldsAndRequirementPolicy(t *testing.T) {
	legacy := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"weight","nameAr":"وزن قديم","unit":"kg","required":false,"excludeFromComparison":true},{"key":"height","unit":"cm","required":true,"linkedFields":[{"key":"device","nameAr":"الجهاز","nameEn":"Device","type":"text"}]},{"key":"measurement_custom","nameAr":"محيط الرأس","nameEn":"Head circumference","unit":"mm","type":"number"}]}`)
	raw, err := EnsureSystemDefinitions(legacy)
	if err != nil {
		t.Fatal(err)
	}
	settings, err := Parse(raw, false)
	if err != nil {
		t.Fatal(err)
	}
	byKey := map[string]Definition{}
	for _, field := range settings.Fields {
		byKey[field.Key] = field
	}
	if len(settings.Fields) != 6 || byKey["weight"].Required || !byKey["height"].Required || len(byKey["height"].LinkedFields) != 1 {
		t.Fatalf("lost requirements/custom links: %s", raw)
	}
	if byKey["measurement_custom"].Unit != "mm" || byKey["measurement_custom"].Protected {
		t.Fatal("custom same-name field acquired canonical meaning")
	}
	if !byKey["weight"].ExcludeFromComparison || byKey["height"].ExcludeFromComparison {
		t.Fatalf("lost comparison visibility: %s", raw)
	}
	for _, key := range []string{"weight", "height", "headCircumference", "bmi"} {
		if !byKey[key].Protected || !IsProtected(key) {
			t.Fatalf("unprotected %s", key)
		}
	}
	if byKey["bmi"].Unit != "kg/m²" || byKey["headCircumference"].Required {
		t.Fatal("invalid fixed/optional definition")
	}
	again, err := EnsureSystemDefinitions(raw)
	if err != nil || string(again) != string(raw) {
		t.Fatalf("upgrade not idempotent: %v", err)
	}
}

func TestProtectedDefinitionsRejectMutationAndDeletion(t *testing.T) {
	base, err := EnsureSystemDefinitions(json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true}]}`))
	if err != nil {
		t.Fatal(err)
	}
	for _, change := range []string{"rename", "unit", "type", "posture", "delete", "protection", "linked"} {
		t.Run(change, func(t *testing.T) {
			var next Settings
			if err := json.Unmarshal(base, &next); err != nil {
				t.Fatal(err)
			}
			field := &next.Fields[1]
			switch change {
			case "rename":
				field.NameAr = "Changed"
			case "unit":
				field.Unit = "g"
			case "type":
				field.Type = "text"
			case "posture":
				field.DefaultPosture = "standing"
			case "delete":
				next.Fields = append(next.Fields[:1], next.Fields[2:]...)
			case "protection":
				field.Protected = false
			case "linked":
				field.LinkedFields = []LinkedField{{NameAr: "إضافي", NameEn: "Extra", Type: "text"}}
			}
			raw, _ := json.Marshal(next)
			if _, err := NormalizeUpdate(base, raw); err == nil {
				t.Fatalf("accepted %s", change)
			}
		})
	}
	if _, err := NormalizeUpdate(base, base); err != nil {
		t.Fatalf("unchanged protected fields rejected: %v", err)
	}
}

func TestBMIAllowsCapturedValueAndCustomDefinitionsStayEditable(t *testing.T) {
	for _, field := range ProtectedDefinitions() {
		if field.Key == "bmi" && ValidateValue(field, 19.0, nil) != nil {
			t.Fatal("rejected an ordinary BMI reading")
		}
	}
	base, _ := EnsureSystemDefinitions(json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"measurement_note","nameAr":"ملاحظة","nameEn":"Note","type":"text"}]}`))
	var settings Settings
	_ = json.Unmarshal(base, &settings)
	settings.Fields[1].NameAr = "وصف جديد"
	raw, _ := json.Marshal(settings)
	if _, err := NormalizeUpdate(base, raw); err != nil {
		t.Fatalf("custom edit rejected: %v", err)
	}
}
