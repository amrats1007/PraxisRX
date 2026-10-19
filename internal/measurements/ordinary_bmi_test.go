package measurements

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestProtectedBMIIsOrdinaryCapturedMeasurement(t *testing.T) {
	raw, err := EnsureSystemDefinitions(json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"bmi","nameAr":"قديم","unit":"kg/m²","protected":true,"derived":true}]}`))
	if err != nil {
		t.Fatal(err)
	}
	settings, err := Parse(raw, false)
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, field := range settings.Fields {
		if IsProtected(field.Key) {
			count++
			if !field.Protected {
				t.Fatalf("unprotected: %s", field.Key)
			}
		}
		if field.Key == "bmi" && (bytes.Contains(raw, []byte(`"derived"`)) || ValidateValue(field, 19.5, nil) != nil) {
			t.Fatal("BMI still depends on growth calculation instead of ordinary numeric capture")
		}
	}
	if count != 4 {
		t.Fatalf("protected catalog: %d", count)
	}
}
