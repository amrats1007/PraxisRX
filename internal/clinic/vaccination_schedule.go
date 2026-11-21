package clinic

import (
	"encoding/json"
	"strings"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

func normalizeScheduleConfirmation(kind string, body, previous map[string]any, catalog config.ClinicalMasters, version int64) (json.RawMessage, error) {
	if kind != "vaccination_administration" && kind != "vaccination_history" {
		return nil, core.E("invalid_input", 400)
	}
	id := textField(body, "scheduleDoseId")
	var snapshot map[string]any
	if previous["scheduleConfirmation"] == true {
		if id != textField(previous, "scheduleDoseId") {
			return nil, core.E("invalid_input", 400)
		}
		snapshot, _ = previous["scheduleDose"].(map[string]any)
	} else {
		if body["vaccinationSettingsVersion"] != float64(version) {
			return nil, core.E("conflict", 409)
		}
		if catalog.VaccinationSchedule != nil {
			for _, dose := range catalog.VaccinationSchedule.Rows {
				if dose.ID == id && dose.Enabled {
					raw, _ := json.Marshal(dose)
					json.Unmarshal(raw, &snapshot)
					break
				}
			}
		}
	}
	if snapshot == nil {
		return nil, core.E("invalid_configuration", 409)
	}
	input, _ := body["answers"].(map[string]any)
	location := textField(input, "administrationLocation")
	if _, supplied := input["administrationLocation"]; !supplied {
		location = textField(previous, "administrationLocation")
		if location == "" && kind == "vaccination_administration" {
			location = "clinic"
		}
	}
	if (kind == "vaccination_administration" && location != "clinic") || (kind == "vaccination_history" && location != "outside") {
		return nil, core.E("invalid_input", 400)
	}
	fields := []config.ExaminationField{
		{ID: "vaccineName", NameAr: "التطعيم", NameEn: "Vaccine", Type: "text", Required: true, Enabled: true},
		{ID: "doseLabel", NameAr: "الجرعة / المرحلة", NameEn: "Dose / Stage", Type: "text", Required: true, Enabled: true},
		{ID: "administrationLocation", NameAr: "مكان أخذ التطعيم", NameEn: "Vaccination Location", Type: "select", Required: true, Enabled: true, Options: []config.ExaminationOption{
			{ID: "outside", NameAr: "تم أخذ التطعيم خارج العيادة", NameEn: "Taken Outside the Clinic"},
			{ID: "clinic", NameAr: "بالعيادة", NameEn: "In Clinic"},
		}},
	}
	answers := map[string]any{"vaccineName": textField(snapshot, "nameAr"), "doseLabel": textField(snapshot, "doseAr"), "administrationLocation": location}
	if location == "clinic" {
		product, lot, notes := strings.TrimSpace(textField(input, "vaccineType")), strings.TrimSpace(textField(input, "lotNumber")), strings.TrimSpace(textField(input, "notes"))
		if product == "" || lot == "" || len(product) > 1200 || len(lot) > 800 || len(notes) > 80000 {
			return nil, core.E("vaccination_product_lot_required", 400)
		}
		fields = append(fields,
			config.ExaminationField{ID: "vaccineType", NameAr: "نوع التطعيم / الاسم التجاري", NameEn: "Vaccine Type / Trade Name", Type: "text", Required: true, Enabled: true},
			config.ExaminationField{ID: "lotNumber", NameAr: "رقم التشغيلة", NameEn: "Lot Number", Type: "text", Required: true, Enabled: true},
			config.ExaminationField{ID: "administeredDate", NameAr: "تاريخ الإعطاء", NameEn: "Administration Date", Type: "date", Enabled: true},
			config.ExaminationField{ID: "notes", NameAr: "ملاحظات", NameEn: "Notes", Type: "textarea", Enabled: true})
		answers["vaccineType"], answers["lotNumber"] = product, lot
		if notes != "" {
			answers["notes"] = notes
		}
	}
	if amount := snapshot["doseAmount"]; amount != nil {
		fields = append(fields,
			config.ExaminationField{ID: "doseAmount", NameAr: "مقدار الجرعة", NameEn: "Dose Amount", Type: "number", Enabled: true},
			config.ExaminationField{ID: "doseUnit", NameAr: "وحدة الجرعة", NameEn: "Dose Unit", Type: "text", Enabled: true})
		answers["doseAmount"], answers["doseUnit"] = amount, snapshot["doseUnit"]
	}
	out := map[string]any{"fields": fields, "answers": answers, "vaccineName": answers["vaccineName"], "doseLabel": answers["doseLabel"], "administrationLocation": location, "scheduleConfirmation": true, "scheduleDoseId": id, "scheduleDose": snapshot, "vaccinationSettingsVersion": version}
	for _, key := range []string{"vaccineType", "lotNumber", "notes"} {
		if value, ok := answers[key]; ok {
			out[key] = value
		}
	}
	if amount := answers["doseAmount"]; amount != nil {
		out["doseAmount"], out["doseUnit"] = amount, answers["doseUnit"]
	}
	if amendment, ok := body["amendment"]; ok {
		out["amendment"] = amendment
	}
	return json.RawMessage(core.JSON(out)), nil
}
