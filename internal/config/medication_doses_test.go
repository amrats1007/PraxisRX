package config

import (
	"encoding/json"
	"math"
	"testing"
)

func TestMedicationDoseSupportsLabelsWithoutLegacyFields(t *testing.T) {
	dose := MedicationDose{ID: "dose", NameAr: "جرعة مسجلة", NameEn: "Recorded dose", Enabled: true}
	if !ValidMedicationDoses([]MedicationDose{dose}) {
		t.Fatal("dose labels should save without amount, unit, schedule, duration or instructions")
	}
	raw, err := json.Marshal(dose)
	if err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"amount", "unit", "schedule", "duration", "instructions"} {
		if _, found := body[key]; found {
			t.Fatalf("label-only dose fabricated %s: %s", key, raw)
		}
	}
}

func TestMedicationDoseRetainsLegacyValidation(t *testing.T) {
	dose := MedicationDose{ID: "dose", NameAr: "جرعة مسجلة", NameEn: "Recorded dose", Amount: 2, Unit: "ml", Schedule: "Recorded schedule", Duration: "Recorded duration", Instructions: "Recorded instructions", Enabled: true}
	if !ValidMedicationDoses([]MedicationDose{dose}) {
		t.Fatal("existing complete dose rejected")
	}
	for _, modify := range []func(*MedicationDose){
		func(d *MedicationDose) { d.Amount = -1 },
		func(d *MedicationDose) { d.Amount = math.NaN() },
		func(d *MedicationDose) { d.Unit = "" },
		func(d *MedicationDose) { d.Schedule = "" },
		func(d *MedicationDose) { d.NameAr = "" },
		func(d *MedicationDose) { d.NameEn = "" },
	} {
		invalid := dose
		modify(&invalid)
		if ValidMedicationDoses([]MedicationDose{invalid}) {
			t.Fatalf("invalid legacy dose accepted: %+v", invalid)
		}
	}
}
