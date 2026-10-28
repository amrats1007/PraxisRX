package app

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"time"
)

func (a *App) masters(w http.ResponseWriter, r *http.Request) {
	var raw string
	var version int
	err := a.Engine.DB.QueryRowContext(r.Context(), "SELECT value,version FROM settings WHERE key='clinicalMasterData'").Scan(&raw, &version)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		core.Fail(w, r, err)
		return
	}
	m := config.ClinicalMasters{Medications: []config.MasterItem{}, Diagnoses: []config.MasterItem{}, Investigations: []config.MasterItem{}}
	if raw != "" && (json.Unmarshal([]byte(raw), &m) != nil || !m.Valid()) {
		core.Fail(w, r, core.E("invalid_configuration", 409))
		return
	}
	filter := func(items []config.MasterItem) []config.MasterItem {
		out := []config.MasterItem{}
		for _, i := range items {
			if i.Enabled {
				out = append(out, i)
			}
		}
		return out
	}
	m.Medications = filter(m.Medications)
	for i := range m.Medications {
		doses := []config.MedicationDose{}
		for _, dose := range m.Medications[i].Doses {
			if dose.Enabled {
				doses = append(doses, dose)
			}
		}
		m.Medications[i].Doses = doses
	}
	// Historical records may reference inactive diagnoses. Callers still keep
	// those entries out of new selections by checking their Enabled flag.
	if r.URL.Query().Get("includeInactiveDiagnoses") != "true" {
		m.Diagnoses = filter(m.Diagnoses)
	}
	// Allergy sources are free text; retain legacy settings only in storage.
	m.Allergens = nil
	m.Investigations = filter(m.Investigations)
	fields := []config.ExaminationField{}
	for _, field := range m.ExaminationFields {
		if field.Enabled {
			fields = append(fields, field)
		}
	}
	m.ExaminationFields = fields
	history := []config.ExaminationField{}
	for _, field := range config.MedicalHistoryDefinitions(m.MedicalHistoryFields) {
		if field.Enabled {
			history = append(history, field)
		}
	}
	m.MedicalHistoryFields = history
	activeFields := func(definitions []config.ExaminationField) []config.ExaminationField {
		out := []config.ExaminationField{}
		for _, field := range definitions {
			if field.Enabled {
				out = append(out, field)
			}
		}
		return out
	}
	m.VaccinationAdministrationFields = activeFields(config.VaccinationDefinitions("vaccination_administration", m.VaccinationFields("vaccination_administration")))
	m.VaccinationHistoryFields = activeFields(config.VaccinationDefinitions("vaccination_history", m.VaccinationHistoryFields))
	m.VaccinationRecommendationFields = activeFields(config.VaccinationDefinitions("vaccination_recommendation", m.VaccinationRecommendationFields))
	if m.VaccinationSchedule != nil {
		rows := []config.VaccinationScheduleDose{}
		for _, row := range m.VaccinationSchedule.Rows {
			if row.Enabled {
				rows = append(rows, row)
			}
		}
		m.VaccinationSchedule.Rows = rows
	}
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	core.Reply(w, 200, map[string]any{"value": m, "version": version, "today": a.Engine.Now().In(loc).Format("2006-01-02")})
}
