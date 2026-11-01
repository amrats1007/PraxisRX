package documents

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type Vault interface {
	Put([]byte) (string, error)
	Get(string) ([]byte, error)
}
type Service struct {
	e *core.Engine
	v Vault
}

func New(e *core.Engine, v Vault) *Service { return &Service{e: e, v: v} }
func (s *Service) Register(m *http.ServeMux, mw core.Middleware) {
	m.Handle("POST /api/v1/staff/print-paper-assets", mw("printing.manage", s.uploadPaper))
	m.Handle("POST /api/v1/staff/print-templates/preview", mw(core.ReadPermissionEntry("printing.manage"), s.preview))
	m.Handle("GET /api/v1/staff/print-paper-assets/{id}", mw(core.ReadPermissionEntry("printing.manage|records.print"), s.paperAsset))
	routes := []struct {
		method, path, perm string
		fn                 http.HandlerFunc
	}{{"GET", "staff/print-templates", "printing.manage|records.print", s.templates}, {"POST", "staff/print-templates", "printing.manage", s.createTemplate}, {"POST", "staff/print-templates/{id}/draft", "printing.manage", s.cloneTemplate}, {"POST", "staff/print-templates/{id}/preview", "printing.manage|records.print", s.preview}, {"POST", "staff/print-templates/{id}/test", "printing.manage", s.testTemplate}, {"POST", "staff/print-templates/{id}/publish", "printing.manage", s.publishTemplate}, {"POST", "staff/records/{id}/print", "records.print", s.printRecord}, {"GET", "staff/print-artifacts/{id}", "records.read|clinical.read", s.artifact}, {"GET", "guardian/print-artifacts/{id}", "guardian.records.read", s.artifact}, {"GET", "staff/print-artifacts", "records.read|clinical.read", s.artifacts}, {"GET", "guardian/print-artifacts", "guardian.records.read", s.artifacts}, {"GET", "staff/records/export", "clinical.read", s.recordsExport}, {"GET", "guardian/records/export", "guardian.records.read", s.recordsExport}, {"GET", "staff/reports/export", "reports.read", s.report}}
	for _, route := range routes {
		entry := route.perm
		if route.method == http.MethodGet || strings.HasSuffix(route.path, "/preview") {
			entry = core.ReadPermissionEntry(entry)
		}
		m.Handle(route.method+" /api/v1/"+route.path, mw(entry, route.fn))
	}
}
func docError(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return core.E("not_found", 404)
	}
	return err
}
func binary(w http.ResponseWriter, media, name string, b []byte) {
	w.Header().Set("Content-Type", media)
	w.Header().Set("Content-Disposition", `inline; filename="`+name+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Write(b)
}
func (s *Service) command(w http.ResponseWriter, r *http.Request, action string, payload any, fn func(*sql.Tx) (any, error)) {
	a := core.ActorFrom(r.Context())
	result, err := s.e.Command(r.Context(), a, core.Key(r), action, r.PathValue("id"), payload, fn)
	core.Handle(w, r, result, docError(err))
}

type Template struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	Body       Layout  `json:"body"`
	Status     string  `json:"status"`
	TestedAt   *string `json:"testedAt"`
	TestedBy   *string `json:"testedBy"`
	TestReason string  `json:"testReason"`
	Version    int64   `json:"version"`
	Revision   int64   `json:"revision"`
	CreatedAt  string  `json:"createdAt"`
}

func scanTemplate(row interface{ Scan(...any) error }) (Template, error) {
	var t Template
	var body string
	err := row.Scan(&t.ID, &t.Name, &body, &t.Status, &t.TestedAt, &t.TestedBy, &t.TestReason, &t.Version, &t.Revision, &t.CreatedAt)
	if err == nil {
		err = json.Unmarshal([]byte(body), &t.Body)
	}
	return t, err
}

const templateCols = "id,name,body,status,tested_at,tested_by,test_reason,version,revision,created_at"

func (s *Service) templates(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !(core.CanAny(actor, "printing.manage|printing.create|printing.read") || actor.Can("records.print")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	filter := ""
	if !core.CanAny(actor, "printing.manage|printing.create|printing.read") {
		filter = " WHERE status='published'"
	}
	rows, err := s.e.DB.QueryContext(r.Context(), "SELECT "+templateCols+" FROM print_templates"+filter+" ORDER BY created_at DESC LIMIT 500")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	out := []Template{}
	for rows.Next() {
		t, err := scanTemplate(rows)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		out = append(out, t)
	}
	core.Handle(w, r, out, rows.Err())
}

type templateInput struct {
	Name    string `json:"name"`
	Body    Layout `json:"body"`
	Version int64  `json:"version"`
}

func (s *Service) createTemplate(w http.ResponseWriter, r *http.Request) { s.saveTemplate(w, r, false) }
func (s *Service) cloneTemplate(w http.ResponseWriter, r *http.Request)  { s.saveTemplate(w, r, true) }
func (s *Service) saveTemplate(w http.ResponseWriter, r *http.Request, clone bool) {
	var p templateInput
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	if strings.TrimSpace(p.Name) == "" || len(p.Name) > 200 || p.Body.Validate() != nil {
		core.Fail(w, r, core.E("invalid_layout", 400))
		return
	}
	s.command(w, r, "print_template.create", p, func(tx *sql.Tx) (any, error) {
		if e := validatePaperReference(tx, r.Context(), p.Body.ReferenceAssetID); e != nil {
			return nil, e
		}
		id := core.ID()
		revision := int64(1)
		p.Body.FamilyID = id
		p.Body.SourceTemplateID = ""
		if clone {
			if err := core.Version(tx, r.Context(), "print_templates", r.PathValue("id"), p.Version); err != nil {
				return nil, err
			}
			old, err := scanTemplate(tx.QueryRowContext(r.Context(), "SELECT "+templateCols+" FROM print_templates WHERE id=?", r.PathValue("id")))
			if err != nil {
				return nil, err
			}
			p.Body.FamilyID = old.Body.FamilyID
			if p.Body.FamilyID == "" {
				p.Body.FamilyID = old.ID
			}
			p.Body.SourceTemplateID = old.ID
			if err = tx.QueryRowContext(r.Context(), `SELECT COALESCE(MAX(revision),0)+1 FROM print_templates
WHERE COALESCE(CASE WHEN json_valid(body) THEN NULLIF(json_extract(body,'$.familyId'),'') END,id)=?`, p.Body.FamilyID).Scan(&revision); err != nil {
				return nil, err
			}
		}
		t := Template{ID: id, Name: p.Name, Body: p.Body, Status: "draft", Version: 1, Revision: revision, CreatedAt: core.Time(s.e.Now())}
		_, err := tx.ExecContext(r.Context(), "INSERT INTO print_templates(id,name,body,status,version,revision,created_at) VALUES(?,?,?,?,?,?,?)", t.ID, t.Name, core.JSON(t.Body), t.Status, t.Version, t.Revision, t.CreatedAt)
		return t, err
	})
}
func (s *Service) preview(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || !(core.CanAny(actor, "printing.manage|printing.create|printing.read") || actor.Can("records.print")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	var p struct {
		Body        Layout                   `json:"body"`
		Values      map[string]string        `json:"values"`
		Format      string                   `json:"format"`
		Medicines   []PrescriptionMedicine   `json:"medicines,omitempty"`
		Tests       []PrescriptionTest       `json:"tests,omitempty"`
		TestContext *prescriptionTestContext `json:"testContext,omitempty"`
	}
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	customLayout := core.CanAny(actor, "printing.manage|printing.create")
	if r.PathValue("id") == "" && !customLayout {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if r.PathValue("id") != "" {
		stored, err := scanTemplate(s.e.DB.QueryRowContext(r.Context(), "SELECT "+templateCols+" FROM print_templates WHERE id=?", r.PathValue("id")))
		if err != nil {
			core.Fail(w, r, docError(err))
			return
		}
		if !customLayout {
			if !actor.Can("printing.read") && stored.Status != "published" {
				core.Fail(w, r, core.E("published_template_required", 409))
				return
			}
			p.Body = stored.Body
		}
	}
	if err := validatePaperReference(s.e.DB, r.Context(), p.Body.ReferenceAssetID); err != nil {
		core.Fail(w, r, err)
		return
	}
	if p.Values == nil {
		p.Values = map[string]string{}
	}
	if p.Medicines != nil {
		p.Values["medicines"] = prescriptionMedicineText(p.Medicines)
	}
	for _, test := range p.Tests {
		if err := validatePrescriptionRowLayout(test.RowLayout); err != nil {
			core.Fail(w, r, core.E("invalid_input", 400))
			return
		}
	}
	var testContent *prescriptionTestContent
	if p.Body.testsStyle() != nil {
		if p.TestContext != nil && p.Body.testsVisible() {
			var err error
			p.Tests, err = s.previewPrescriptionTests(r.Context(), *p.TestContext)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
		}
		content := p.Body.requestedTestContent(p.Tests, r.Header.Get("Accept-Language"))
		testContent = &content
		p.Values["tests"] = content.text()
	}
	if p.Body.Preprinted {
		visible := map[string]bool{}
		for _, field := range p.Body.Fields {
			if field.Visible {
				visible[field.Key] = true
			}
		}
		for _, key := range []string{"medicines", "instructions", "diagnosis", "tests"} {
			if p.Values[key] != "" && !visible[key] {
				core.Fail(w, r, core.E("clinical_field_missing_in_template", 422))
				return
			}
		}
	}
	if err := addClinicTemplateValues(r.Context(), s.e.DB, p.Values); err != nil {
		core.Fail(w, r, err)
		return
	}
	b, svg, err := renderWithTests(prescriptionDisplayLayout(p.Body, r.Header.Get("Accept-Language")), p.Values, testContent, p.Medicines)
	if err != nil {
		core.Fail(w, r, core.E("layout_overflow_or_invalid", 422))
		return
	}
	if p.Format == "pdf" {
		binary(w, "application/pdf", "preview.pdf", b)
	} else if p.Format == "" || p.Format == "svg" {
		binary(w, "image/svg+xml", "preview.svg", []byte(svg))
	} else {
		core.Fail(w, r, core.E("invalid_input", 400))
	}
}
func (s *Service) testTemplate(w http.ResponseWriter, r *http.Request) {
	var p struct {
		Version int64  `json:"version"`
		Printed bool   `json:"printed"`
		Reason  string `json:"reason"`
	}
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !p.Printed || strings.TrimSpace(p.Reason) == "" || len(p.Reason) > 2000 {
		core.Fail(w, r, core.E("physical_test_confirmation_required", 400))
		return
	}
	s.command(w, r, "print_template.physical_test", p, func(tx *sql.Tx) (any, error) {
		t, err := scanTemplate(tx.QueryRowContext(r.Context(), "SELECT "+templateCols+" FROM print_templates WHERE id=?", r.PathValue("id")))
		if err != nil {
			return nil, err
		}
		if t.Status != "draft" || t.Version != p.Version {
			return nil, core.E("conflict", 409)
		}
		stamp := core.Time(s.e.Now())
		actor := core.ActorFrom(r.Context()).ID
		t.TestedAt = &stamp
		t.TestedBy = &actor
		t.TestReason = p.Reason
		t.Version++
		_, err = tx.ExecContext(r.Context(), "UPDATE print_templates SET tested_at=?,tested_by=?,test_reason=?,version=? WHERE id=?", stamp, actor, p.Reason, t.Version, t.ID)
		return t, err
	})
}
func (s *Service) publishTemplate(w http.ResponseWriter, r *http.Request) {
	var p struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "print_template.publish", p, func(tx *sql.Tx) (any, error) {
		t, err := scanTemplate(tx.QueryRowContext(r.Context(), "SELECT "+templateCols+" FROM print_templates WHERE id=?", r.PathValue("id")))
		if err != nil {
			return nil, err
		}
		if t.Status != "draft" || t.Version != p.Version {
			return nil, core.E("conflict", 409)
		}
		if t.TestedAt == nil || t.TestedBy == nil {
			return nil, core.E("physical_test_required", 409)
		}
		t.Status = "published"
		t.Version++
		_, err = tx.ExecContext(r.Context(), "UPDATE print_templates SET status='published',version=? WHERE id=?", t.Version, t.ID)
		return t, err
	})
}

type Artifact struct {
	ID              string `json:"id"`
	PatientID       string `json:"patientId"`
	RecordID        string `json:"recordId"`
	TemplateID      string `json:"templateId"`
	TemplateVersion int64  `json:"templateVersion"`
	RecordVersion   int64  `json:"recordVersion"`
	Hash            string `json:"hash"`
	CreatedAt       string `json:"createdAt"`
}

func (s *Service) printRecord(w http.ResponseWriter, r *http.Request) {
	var p struct {
		TemplateID string `json:"templateId"`
		Version    *int64 `json:"version,omitempty"`
	}
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	r = r.WithContext(core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		actor := core.ActorFrom(r.Context())
		if actor.Portal != "staff" || !(actor.Can("records.read") || actor.Can("clinical.read")) {
			return core.E("forbidden", 403)
		}
		var n int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM records r WHERE r.id=? AND "+core.ExternalSavedRecord, r.PathValue("id")).Scan(&n); err != nil {
			return err
		}
		if n != 1 {
			return core.E("not_found", 404)
		}
		return nil
	}))
	s.command(w, r, "record.print", p, func(tx *sql.Tx) (any, error) {
		actor := core.ActorFrom(r.Context())
		if actor.Portal != "staff" || !(actor.Can("records.read") || actor.Can("clinical.read")) {
			return nil, core.E("forbidden", 403)
		}
		var patient, visit, body, status, name, dob, createdAt, physician string
		var dobEstimated bool
		var version int64
		err := tx.QueryRowContext(r.Context(), "SELECT r.patient_id,COALESCE(r.visit_id,''),r.body,r.status,r.version,p.name,p.dob,p.dob_estimated,r.created_at,coalesce(creator.name,'') FROM records r JOIN patients p ON p.id=r.patient_id LEFT JOIN users creator ON creator.id=r.created_by WHERE r.id=? AND "+core.ExternalSavedRecord, r.PathValue("id")).Scan(&patient, &visit, &body, &status, &version, &name, &dob, &dobEstimated, &createdAt, &physician)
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
		values := map[string]string{"patientName": name, "dob": patientDOBText(dob, dobEstimated), "recordDate": recordTime.In(zone).Format("2006-01-02 15:04"), "physician": physician}
		if t.Body.Preprinted {
			values = map[string]string{}
		}
		for _, key := range []string{"instructions", "diagnosis"} {
			values[key] = clinicalText(clinical[key])
		}
		values["medicines"] = medicineText(clinical["medicines"])
		values["tests"] = testText(clinical["tests"])
		var testContent *prescriptionTestContent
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
		pdf, _, err := renderWithTests(prescriptionDisplayLayout(t.Body, r.Header.Get("Accept-Language")), values, testContent, recordMedicines(clinical["medicines"]))
		if err != nil {
			return nil, core.E("layout_overflow_or_invalid", 422)
		}
		if s.v == nil {
			return nil, core.E("vault_unavailable", 503)
		}
		blob, err := s.v.Put(pdf)
		if err != nil {
			return nil, err
		}
		h := sha256.Sum256(pdf)
		a := Artifact{core.ID(), patient, r.PathValue("id"), t.ID, t.Version, version, hex.EncodeToString(h[:]), core.Time(s.e.Now())}
		_, err = tx.ExecContext(r.Context(), "INSERT INTO print_artifacts(id,patient_id,record_id,template_id,template_version,record_version,hash,blob_key,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", a.ID, a.PatientID, a.RecordID, a.TemplateID, a.TemplateVersion, a.RecordVersion, a.Hash, blob, actor.ID, a.CreatedAt)
		return a, err
	})
}

func patientDOBText(dob string, estimated bool) string {
	if estimated && dob != "" {
		return dob + " (تقريبي / Approx.)"
	}
	return dob
}

// Clinic identity keys are optional template fields. They are populated after
// checking the required clinical fields so existing published layouts remain valid.
func addClinicTemplateValues(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, values map[string]string) error {
	var raw string
	if err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='clinic'").Scan(&raw); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	var clinic config.Clinic
	if err := json.Unmarshal([]byte(raw), &clinic); err != nil {
		return err
	}
	phone := clinic.Phone
	var contacts []string
	for _, contact := range clinic.Phones {
		if strings.TrimSpace(contact.Number) == "" {
			continue
		}
		if len(contacts) == 0 {
			phone = contact.Number
		}
		line := contact.Number
		label := strings.TrimSpace(contact.Label)
		if label == "" {
			label = contact.Kind
		}
		if label != "" {
			line = label + ": " + line
		}
		contacts = append(contacts, line)
	}
	if len(contacts) == 0 && phone != "" {
		contacts = append(contacts, phone)
	}
	for key, value := range map[string]string{"clinicNameAr": clinic.NameAr, "clinicNameEn": clinic.NameEn, "specialtyAr": clinic.SpecialtyAr, "specialtyEn": clinic.SpecialtyEn, "address": clinic.Address, "addressEn": clinic.AddressEn, "phone": phone, "phones": strings.Join(contacts, "\n")} {
		if _, supplied := values[key]; !supplied {
			values[key] = value
		}
	}
	return nil
}

func clinicalText(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	if a, ok := v.([]any); ok {
		var out []string
		for _, v := range a {
			out = append(out, clinicalText(v))
		}
		return strings.Join(out, "\n")
	}
	if _, ok := v.(map[string]any); ok {
		return core.JSON(v)
	}
	return fmt.Sprint(v)
}
func medicineText(v any) string {
	a, ok := v.([]any)
	if !ok {
		return clinicalText(v)
	}
	var lines []string
	for _, item := range a {
		m, ok := item.(map[string]any)
		if !ok {
			lines = append(lines, clinicalText(item))
			continue
		}
		var parts []string
		for _, k := range []string{"name", "amount", "unit", "schedule", "duration", "instructions"} {
			if val := clinicalText(m[k]); val != "" {
				parts = append(parts, val)
			}
		}
		lines = append(lines, strings.Join(parts, " — "))
	}
	return strings.Join(lines, "\n")
}
func testText(v any) string {
	a, ok := v.([]any)
	if !ok {
		return clinicalText(v)
	}
	var out []string
	for _, item := range a {
		m, ok := item.(map[string]any)
		if !ok {
			out = append(out, clinicalText(item))
			continue
		}
		out = append(out, clinicalText(m["name"])+" "+clinicalText(m["instructions"]))
	}
	return strings.Join(out, "\n")
}
func (s *Service) artifact(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	var blob, hash, patient, status string
	var restricted int
	err := s.e.DB.QueryRowContext(r.Context(), "SELECT a.blob_key,a.hash,a.patient_id,r.status,r.restricted FROM print_artifacts a JOIN records r ON r.id=a.record_id WHERE a.id=? AND a.patient_id=r.patient_id AND "+core.ExternalSavedRecord, r.PathValue("id")).Scan(&blob, &hash, &patient, &status, &restricted)
	if err != nil {
		core.Fail(w, r, docError(err))
		return
	}
	guardianRoute := strings.Contains(r.URL.Path, "/guardian/")
	if guardianRoute {
		if a.Portal != "guardian" {
			core.Fail(w, r, core.E("not_found", 404))
			return
		}
		var visible int
		err = s.e.DB.QueryRowContext(r.Context(), "SELECT count(*) FROM print_artifacts a JOIN records r ON r.id=a.record_id WHERE a.id=? AND a.patient_id=r.patient_id AND "+guardianArtifactVisibility+" AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=r.patient_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)", r.PathValue("id"), a.ID).Scan(&visible)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		if visible == 0 {
			core.Fail(w, r, core.E("not_found", 404))
			return
		}
	} else if a.Portal != "staff" || !(a.Can("records.read") || a.Can("clinical.read")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if s.v == nil {
		core.Fail(w, r, core.E("vault_unavailable", 503))
		return
	}
	b, err := s.v.Get(blob)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	h := sha256.Sum256(b)
	if hex.EncodeToString(h[:]) != hash {
		core.Fail(w, r, core.E("artifact_integrity_failure", 500))
		return
	}
	binary(w, "application/pdf", "prescription.pdf", b)
}
func (s *Service) report(w http.ResponseWriter, r *http.Request) {
	from, err := time.Parse("2006-01-02", r.URL.Query().Get("from"))
	if err != nil {
		core.Fail(w, r, core.E("date_range_required", 400))
		return
	}
	to, err := time.Parse("2006-01-02", r.URL.Query().Get("to"))
	if err != nil || to.Before(from) || to.Sub(from) > (clinic.ReportMaxDays-1)*24*time.Hour {
		core.Fail(w, r, core.E("bounded_date_range_required", 400))
		return
	}
	zone, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	start := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, zone)
	end := time.Date(to.Year(), to.Month(), to.Day()+1, 0, 0, 0, 0, zone)
	title, heads, data, err := s.exportReport(r.Context(), r.URL.Query().Get("report"), start, end, from.Format("2006-01-02"), to.Format("2006-01-02"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	for _, row := range data {
		for i, value := range row {
			if stamp, e := time.Parse(time.RFC3339Nano, value); e == nil {
				row[i] = stamp.In(zone).Format("2006-01-02 15:04:05")
			}
		}
	}
	if len(data) > 10000 {
		core.Fail(w, r, core.E("report_too_large_narrow_dates", 422))
		return
	}
	format := r.URL.Query().Get("format")
	b, media, err := Export(format, title, heads, data)
	if err != nil {
		core.Fail(w, r, core.E("export_failed", 422))
		return
	}
	w.Header().Set("X-Report-Rows", strconv.Itoa(len(data)))
	binary(w, media, "report."+format, b)
}
