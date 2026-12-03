package measurements

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestFirstMeasurementNormalizationRetainsLegacyFieldsAndProtectsSystemKeys(t *testing.T) {
	raw := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","unit":"cm","required":true,"defaultPosture":"recumbent","excludeFromComparison":true},{"key":"","nameAr":"ملاحظة","nameEn":"Note","type":"text","linkedFields":[{"key":"","nameAr":"تفصيل","nameEn":"Detail","type":"text"}]}]}`)
	normalized, err := NormalizeUpdate(nil, raw)
	if err != nil {
		t.Fatal(err)
	}
	settings, err := Parse(normalized, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(settings.Fields) != 3 {
		t.Fatal("initialization added unrequested legacy requirements", settings.Fields)
	}
	height := settings.Fields[1]
	if !height.Protected || !height.Required || height.DefaultPosture != "recumbent" || height.NameEn != "Length / Height" || !height.ExcludeFromComparison {
		t.Fatal("initialization lost legacy meaning", height)
	}
	custom := settings.Fields[2]
	if !strings.HasPrefix(custom.Key, "measurement_") || !strings.HasPrefix(custom.LinkedFields[0].Key, "field_") {
		t.Fatal("new definitions did not receive server keys", custom)
	}
	for _, bad := range []string{
		`{"fields":[{"key":"chiefComplaint","required":true},{"key":"forged","nameAr":"ملاحظة","nameEn":"Note","type":"text"}]}`,
		`{"fields":[{"key":"chiefComplaint","required":true},{"key":"height","unit":"cm","linkedFields":[{"key":"forged","nameAr":"تفصيل","nameEn":"Detail","type":"text"}]}]}`,
	} {
		if _, err := NormalizeUpdate(nil, json.RawMessage(bad)); err == nil {
			t.Fatal("accepted caller-supplied initial key", bad)
		}
	}
	height.NameEn = "Changed protected height"
	settings.Fields[1] = height
	changed, _ := json.Marshal(settings)
	if _, err := NormalizeUpdate(normalized, changed); err == nil {
		t.Fatal("saved system definition became editable")
	}
}
