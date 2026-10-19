package measurements

import (
	"encoding/json"
	"testing"
)

func TestNormalizeUpdateGeneratesImmutableKeys(t *testing.T) {
	previous := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","unit":"cm","defaultPosture":"standing"}]}`)
	incoming := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","unit":"cm","defaultPosture":"recumbent","linkedFields":[{"key":"","nameAr":"الطريقة","nameEn":"Method","type":"text"}]},{"key":"","nameAr":"الملاحظة","nameEn":"Note","type":"text"}]}`)
	normalized, err := NormalizeUpdate(previous, incoming)
	if err != nil {
		t.Fatal(err)
	}
	var settings Settings
	if err := json.Unmarshal(normalized, &settings); err != nil {
		t.Fatal(err)
	}
	generated := settings.Fields[2].Key
	if generated == "" || generated == "height" || settings.Fields[1].LinkedFields[0].Key == "" {
		t.Fatalf("missing generated keys: %s", normalized)
	}
	again, err := NormalizeUpdate(normalized, normalized)
	if err != nil || string(again) != string(normalized) {
		t.Fatalf("retained keys changed: %s, %v", again, err)
	}
	forged := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"renamedHeight","unit":"cm","nameAr":"طول","nameEn":"Height"}]}`)
	if _, err := NormalizeUpdate(previous, forged); err == nil {
		t.Fatal("accepted a caller-supplied new key")
	}
}

func TestTypedLinkedDefinitionsAndValues(t *testing.T) {
	raw := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"reading","nameAr":"قراءة","nameEn":"Reading","unit":"kg","type":"number","linkedFields":[{"key":"method","nameAr":"الطريقة","nameEn":"Method","type":"select","required":true,"options":[{"value":"manual","nameAr":"يدوي","nameEn":"Manual"}]},{"key":"confirmed","nameAr":"تم التحقق","nameEn":"Confirmed","type":"boolean"}]}]}`)
	settings, err := Parse(raw, false)
	if err != nil {
		t.Fatal(err)
	}
	field := settings.Fields[1]
	if err := ValidateValue(field, 0.0, map[string]any{"method": "manual", "confirmed": false}); err != nil {
		t.Fatal(err)
	}
	for _, values := range []map[string]any{{}, {"method": "unknown"}, {"method": "manual", "confirmed": "false"}, {"method": "manual", "forged": "value"}} {
		if err := ValidateValue(field, 0.0, values); err == nil {
			t.Fatalf("accepted invalid linked values %#v", values)
		}
	}
	if err := ValidateValue(field, "12", map[string]any{"method": "manual"}); err == nil {
		t.Fatal("accepted a numeric string")
	}
}

func TestComplaintAndBuiltinTypeRestrictions(t *testing.T) {
	for _, raw := range []string{
		`{"fields":[{"key":"chiefComplaint","required":true,"linkedFields":[{"key":"extra","nameAr":"ا","nameEn":"a","type":"text"}]}]}`,
		`{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","unit":"cm","type":"text"}]}`,
		`{"fields":[{"key":"chiefComplaint","required":true},{"key":"custom","nameAr":"ا","nameEn":"a","type":"select","options":[]}]}`,
	} {
		if _, err := Parse(json.RawMessage(raw), false); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
}
