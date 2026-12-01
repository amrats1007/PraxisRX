package app

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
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
	plans := []config.TreatmentPlanTemplate{}
	for _, plan := range m.TreatmentPlans {
		if plan.Enabled {
			plans = append(plans, plan)
		}
	}
	m.TreatmentPlans = plans
	m.ExaminationFields = config.ActiveExaminationFields(m.ExaminationFields)
	if m.ClinicalTabs != nil {
		tabs := *m.ClinicalTabs
		tabs.Tabs = make([]config.ClinicalTab, len(m.ClinicalTabs.Tabs))
		for i, tab := range m.ClinicalTabs.Tabs {
			active := config.ActiveExaminationFields(tab.Fields)
			if tab.Custom && len(active) == 0 {
				tab.Enabled = false
			}
			tab.Fields = active
			tabs.Tabs[i] = tab
		}
		m.ClinicalTabs = &tabs
	}
	m.MedicalHistoryFields = config.ActiveExaminationFields(config.MedicalHistoryDefinitions(m.MedicalHistoryFields))
	activeFields := config.ActiveExaminationFields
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

type diagnosisCatalogInput struct {
	NameAr   string `json:"nameAr"`
	NameEn   string `json:"nameEn"`
	Code     string `json:"code,omitempty"`
	ParentID string `json:"parentId,omitempty"`
}

// sameDiagnosisName compares catalog names the way clinicians perceive them.
func sameDiagnosisName(a, b string) bool {
	a, b = strings.Join(strings.Fields(a), " "), strings.Join(strings.Fields(b), " ")
	return a != "" && strings.EqualFold(a, b)
}

// addDiagnosis lets a clinician extend the diagnosis catalog while documenting
// an encounter. An enabled entry with the same name is reused, not duplicated.
func (a *App) addDiagnosis(w http.ResponseWriter, r *http.Request) {
	var in diagnosisCatalogInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	in.NameAr, in.NameEn = strings.TrimSpace(in.NameAr), strings.TrimSpace(in.NameEn)
	in.Code, in.ParentID = strings.TrimSpace(in.Code), strings.TrimSpace(in.ParentID)
	// A clinician may type a single name; it then labels both languages.
	if in.NameAr == "" {
		in.NameAr = in.NameEn
	}
	if in.NameEn == "" {
		in.NameEn = in.NameAr
	}
	if in.NameAr == "" || len(in.NameAr) > 300 || len(in.NameEn) > 300 || len(in.Code) > 100 || len(in.ParentID) > 80 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	actor := core.ActorFrom(r.Context())
	result, err := a.Engine.Command(r.Context(), actor, core.Key(r), "diagnosis.catalog.add", "clinicalMasterData", in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		var raw string
		var version int64
		err := tx.QueryRowContext(ctx, "SELECT value,version FROM settings WHERE key='clinicalMasterData'").Scan(&raw, &version)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		document := map[string]json.RawMessage{}
		if raw != "" && json.Unmarshal([]byte(raw), &document) != nil {
			return nil, core.E("invalid_configuration", 409)
		}
		diagnoses := []config.MasterItem{}
		if stored, ok := document["diagnoses"]; ok && string(stored) != "null" && json.Unmarshal(stored, &diagnoses) != nil {
			return nil, core.E("invalid_configuration", 409)
		}
		parentFound := in.ParentID == ""
		for _, item := range diagnoses {
			if item.ID == in.ParentID {
				parentFound = true
			}
			if item.Enabled && (sameDiagnosisName(item.NameAr, in.NameAr) || sameDiagnosisName(item.NameEn, in.NameEn) || sameDiagnosisName(item.NameAr, in.NameEn) || sameDiagnosisName(item.NameEn, in.NameAr)) {
				return map[string]any{"diagnosis": item, "created": false, "version": version}, nil
			}
		}
		if !parentFound {
			return nil, core.E("invalid_input", 400)
		}
		item := config.MasterItem{ID: core.ID(), NameAr: in.NameAr, NameEn: in.NameEn, Code: in.Code, ParentID: in.ParentID, Enabled: true}
		diagnoses = append(diagnoses, item)
		document["diagnoses"] = json.RawMessage(core.JSON(diagnoses))
		value := core.JSON(document)
		var check config.ClinicalMasters
		decoder := json.NewDecoder(strings.NewReader(value))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&check) != nil || !check.Valid() {
			return nil, core.E("invalid_configuration", 409)
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=excluded.version,updated_at=excluded.updated_at", value, version+1, core.Time(a.Engine.CommandTime(tx))); err != nil {
			return nil, err
		}
		return map[string]any{"diagnosis": item, "created": true, "version": version + 1}, nil
	})
	core.Handle(w, r, result, err)
}
