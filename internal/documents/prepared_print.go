package documents

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

type recordPrintInput struct {
	TemplateID string `json:"templateId"`
	Version    *int64 `json:"version,omitempty"`
}

// Everything that can affect the rendered document is captured before expensive
// work and compared again in the final writer transaction.
type preparedPrintPlan struct {
	RecordID, PatientID, VisitID, RecordBody, RecordStatus string
	PatientName, DOB, CreatedAt, Physician, Language       string
	DOBEstimated                                           bool
	RecordVersion                                          int64
	Template                                               Template
	Values                                                 map[string]string
	Tests                                                  *prescriptionTestContent
	RequestedTests                                         []PrescriptionTest
	Medicines                                              []PrescriptionMedicine
}

func (p *preparedPrintPlan) fingerprint() [32]byte { return sha256.Sum256([]byte(core.JSON(p))) }

type recordPrintRenderer func(Layout, map[string]string, *prescriptionTestContent, ...[]PrescriptionMedicine) ([]byte, string, error)

func (s *Service) prepareRecordPrint(r *http.Request, p recordPrintInput) (*preparedPrintPlan, error) {
	tx, err := s.e.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	plan, err := loadPreparedPrint(tx, r, p, s.e.Now())
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return plan, nil
}
func loadPreparedPrint(tx *sql.Tx, r *http.Request, p recordPrintInput, now time.Time) (*preparedPrintPlan, error) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !(actor.Can("records.read") || actor.Can("clinical.read")) {
		return nil, core.E("forbidden", 403)
	}
	var patient, visit, kind, body, status, name, dob, createdAt, physician string
	var dobEstimated bool
	var version int64
	err := tx.QueryRowContext(r.Context(), "SELECT r.patient_id,COALESCE(r.visit_id,''),r.kind,r.body,r.status,r.version,p.name,p.dob,p.dob_estimated,r.created_at,coalesce(creator.name,'') FROM records r JOIN patients p ON p.id=r.patient_id LEFT JOIN users creator ON creator.id=r.created_by WHERE r.id=? AND "+core.ExternalSavedRecord, r.PathValue("id")).Scan(&patient, &visit, &kind, &body, &status, &version, &name, &dob, &dobEstimated, &createdAt, &physician)
	if err != nil {
		return nil, err
	}
	if status != "saved" || name == "" || dob == "" {
		return nil, core.E("saved_patient_context_required", 409)
	}
	if p.Version == nil {
		return nil, core.E("version_required", 400)
	}
	if p.Version != nil && *p.Version != version {
		return nil, core.E("conflict", 409)
	}
	t, err := scanTemplate(tx.QueryRowContext(r.Context(), "SELECT "+templateCols+" FROM print_templates WHERE id=?", p.TemplateID))
	if err != nil {
		return nil, err
	}
	if t.Status != "published" {
		return nil, core.E("published_template_required", 409)
	}
	// A treatment plan template has no medicine area, so it prints plans only.
	if t.Body.Purpose == TreatmentPlanPurpose && kind != "treatment_plan" {
		return nil, core.E("template_purpose_mismatch", 409)
	}
	var clinical map[string]any
	if err = json.Unmarshal([]byte(body), &clinical); err != nil {
		return nil, err
	}
	recordTime, err := time.Parse(time.RFC3339Nano, createdAt)
	if err != nil {
		return nil, core.E("invalid_record_timestamp", 422)
	}
	zone, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		return nil, err
	}
	values := map[string]string{"patientName": name, "dob": patientDOBText(dob, dobEstimated), "recordDate": recordTime.In(zone).Format("2006-01-02" + core.DateTimeSeparator + "15:04"), "physician": physician}
	if t.Body.Preprinted {
		values = map[string]string{}
	}
	for _, key := range []string{"instructions", "diagnosis"} {
		values[key] = clinicalText(clinical[key])
	}
	if raw, _ := clinical["document"].(string); raw != "" && kind == "treatment_plan" {
		plan, err := core.ParsePlanDocument(raw, values["instructions"])
		if err != nil {
			return nil, core.E("invalid_record_body", 422)
		}
		t.Body.Fields = append([]Field(nil), t.Body.Fields...)
		for i := range t.Body.Fields {
			if t.Body.Fields[i].Key == "instructions" {
				t.Body.Fields[i].plan = plan
			}
		}
	}
	values["medicines"] = medicineText(clinical["medicines"])
	values["tests"] = testText(clinical["tests"])
	var testContent *prescriptionTestContent
	var requestedTests []PrescriptionTest
	if t.Body.testsStyle() != nil {
		values["tests"] = ""
		if t.Body.testsVisible() {
			selectedIDs, err := prescriptionTestSelection(body)
			if err != nil {
				return nil, err
			}
			tests, err := visitPrescriptionTests(r.Context(), tx, patient, visit, selectedIDs)
			if err != nil {
				return nil, err
			}
			overrides, err := savedPrescriptionTestPrintOverrides(body)
			if err != nil {
				return nil, err
			}
			applyPrescriptionTestPrintOverrides(tests, overrides)
			requestedTests = tests
			content := t.Body.requestedTestContent(tests, r.Header.Get("Accept-Language"))
			testContent = &content
			values["tests"] = content.text()
		}
	}
	present := map[string]bool{}
	for _, field := range t.Body.Fields {
		if field.Visible && field.Key != "" {
			present[field.Key] = true
		}
	}
	for key, value := range values {
		if value != "" && !present[key] {
			return nil, core.E("clinical_field_missing_in_template", 422)
		}
	}
	if err = addClinicTemplateValues(r.Context(), tx, values); err != nil {
		return nil, err
	}
	if err = addPrescriptionPatientValues(r.Context(), tx, t.Body, values, patient, visit, r.Header.Get("Accept-Language"), now); err != nil {
		return nil, err
	}
	return &preparedPrintPlan{
		RecordID: r.PathValue("id"), PatientID: patient, VisitID: visit,
		RecordBody: body, RecordStatus: status, RecordVersion: version,
		PatientName: name, DOB: dob, DOBEstimated: dobEstimated,
		CreatedAt: createdAt, Physician: physician, Language: r.Header.Get("Accept-Language"),
		Template: t, Values: values, Tests: testContent, RequestedTests: requestedTests,
		Medicines: recordMedicines(clinical["medicines"]),
	}, nil
}
