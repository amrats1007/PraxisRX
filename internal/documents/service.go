package documents

import (
	"bytes"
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
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Vault interface {
	Put([]byte) (string, error)
	Get(string) ([]byte, error)
}
type Service struct {
	e           *core.Engine
	v           Vault
	workSlots   chan struct{}
	renderPrint recordPrintRenderer
}

func New(e *core.Engine, v Vault) *Service {
	return &Service{e: e, v: v, workSlots: make(chan struct{}, 2)}
}
func (s *Service) Register(m *http.ServeMux, mw core.Middleware) {
	m.Handle("POST /api/v1/staff/print-paper-assets", mw("printing.manage", s.uploadPaper))
	m.Handle("POST /api/v1/staff/print-templates/preview", mw(core.ReadPermissionEntry("printing.manage"), s.documentBudget(s.preview)))
	m.Handle("GET /api/v1/staff/print-paper-assets/{id}", mw(core.ReadPermissionEntry("printing.manage|records.print"), s.paperAsset))
	routes := []struct {
		method, path, perm string
		fn                 http.HandlerFunc
	}{{"GET", "staff/print-templates", "printing.manage|records.print", s.templates}, {"POST", "staff/print-templates", "printing.manage", s.createTemplate}, {"POST", "staff/print-templates/{id}/draft", "printing.manage", s.cloneTemplate}, {"POST", "staff/print-templates/{id}/preview", "printing.manage|records.print", s.preview}, {"POST", "staff/print-templates/{id}/test", "printing.manage", s.testTemplate}, {"POST", "staff/print-templates/{id}/publish", "printing.manage", s.publishTemplate}, {"POST", "staff/print-templates/{id}/delete", "printing.delete", s.deleteTemplate}, {"POST", "staff/records/{id}/print", "records.print", s.printRecord}, {"GET", "staff/print-artifacts/{id}", "records.read|clinical.read", s.artifact}, {"GET", "guardian/print-artifacts/{id}", "guardian.records.read", s.artifact}, {"GET", "staff/print-artifacts", "records.read|clinical.read", s.artifacts}, {"GET", "guardian/print-artifacts", "guardian.records.read", s.artifacts}, {"GET", "staff/records/export", "clinical.read", s.recordsExport}, {"GET", "guardian/records/export", "guardian.records.read", s.recordsExport}, {"GET", "staff/reports/export", "reports.read", s.report}}
	for _, route := range routes {
		entry := route.perm
		if route.method == http.MethodGet || strings.HasSuffix(route.path, "/preview") {
			entry = core.ReadPermissionEntry(entry)
		}
		handler := route.fn
		if heavyDocumentRoute(route.path) {
			handler = s.documentBudget(handler)
		}
		m.Handle(route.method+" /api/v1/"+route.path, mw(entry, handler))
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
	filter := " WHERE status<>'deleted'"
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
			if old.Status == "deleted" {
				return nil, core.E("not_found", 404)
			}
			p.Body.FamilyID = old.Body.FamilyID
			if p.Body.FamilyID == "" {
				p.Body.FamilyID = old.ID
			}
			p.Body.SourceTemplateID = old.ID
			if old.Status == "draft" {
				// A draft is still being prepared: save the edit in place
				// instead of opening another draft revision.
				p.Body.SourceTemplateID = old.Body.SourceTemplateID
				if core.JSON(p.Body) != core.JSON(old.Body) {
					// The physical print test no longer describes the edited layout.
					old.TestedAt, old.TestedBy, old.TestReason = nil, nil, ""
				}
				old.Name, old.Body = p.Name, p.Body
				old.Version++
				_, err = tx.ExecContext(r.Context(), "UPDATE print_templates SET name=?,body=?,tested_at=?,tested_by=?,test_reason=?,version=? WHERE id=?", old.Name, core.JSON(old.Body), old.TestedAt, old.TestedBy, old.TestReason, old.Version, old.ID)
				return old, err
			}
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
		// Clinical previews resolve the patient's print fields on the server.
		PatientContext *prescriptionPatientContext `json:"patientContext,omitempty"`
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
	if p.PatientContext != nil {
		if err := s.previewPatientValues(r.Context(), p.Body, *p.PatientContext, p.Values, r.Header.Get("Accept-Language")); err != nil {
			core.Fail(w, r, err)
			return
		}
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

// Deleting hides a draft or published layout from the library and from new
// prescriptions. The row is kept because issued print artifacts reference it.
func (s *Service) deleteTemplate(w http.ResponseWriter, r *http.Request) {
	var p struct {
		Version int64 `json:"version"`
	}
	if err := core.Decode(r, &p); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "print_template.delete", p, func(tx *sql.Tx) (any, error) {
		t, err := scanTemplate(tx.QueryRowContext(r.Context(), "SELECT "+templateCols+" FROM print_templates WHERE id=?", r.PathValue("id")))
		if err != nil {
			return nil, err
		}
		if t.Status == "deleted" {
			return nil, core.E("not_found", 404)
		}
		if t.Version != p.Version {
			return nil, core.E("conflict", 409)
		}
		t.Status = "deleted"
		t.Version++
		_, err = tx.ExecContext(r.Context(), "UPDATE print_templates SET status='deleted',version=? WHERE id=?", t.Version, t.ID)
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
	var p recordPrintInput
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
	actor := core.ActorFrom(r.Context())
	required := core.PermissionRequirements{"records.print", "records.read|clinical.read"}
	r = r.WithContext(core.WithPermissionResolver(r.Context(), func(*sql.Tx) (core.PermissionRequirements, error) { return required, nil }))
	// This preflight is short; final Command still rechecks current session,
	// permissions, applications and resource guards before fresh work or replay.
	if err := s.e.CheckApplicationPermissions(r.Context(), actor, required, map[string]int{"documents": 2}); err != nil {
		core.Fail(w, r, docError(err))
		return
	}
	key := core.Key(r)
	if strings.TrimSpace(key) == "" || len(key) > 128 {
		core.Fail(w, r, core.E("idempotency_required", 400))
		return
	}
	var receipt bool
	if err := s.e.DB.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM commands WHERE actor_id=? AND command_key=?)", actor.ID, key).Scan(&receipt); err != nil {
		core.Fail(w, r, err)
		return
	}
	if receipt {
		// Replay never re-renders, nor does it compare the old receipt's requested
		// record version with a newer record. Engine.Command owns replay authority.
		s.command(w, r, "record.print", p, func(*sql.Tx) (any, error) { return nil, core.E("print_receipt_unavailable", 409) })
		return
	}
	plan, err := s.prepareRecordPrint(r, p)
	if err != nil {
		core.Fail(w, r, docError(err))
		return
	}
	fingerprint := plan.fingerprint()
	renderer := s.renderPrint
	if renderer == nil {
		renderer = renderWithTests
	}
	pdf, _, err := renderer(prescriptionDisplayLayout(plan.Template.Body, plan.Language), plan.Values, plan.Tests, plan.Medicines)
	if err != nil {
		core.Fail(w, r, core.E("layout_overflow_or_invalid", 422))
		return
	}
	if err = r.Context().Err(); err != nil {
		core.Fail(w, r, err)
		return
	}
	if s.v == nil {
		core.Fail(w, r, core.E("vault_unavailable", 503))
		return
	}
	digest := sha256.Sum256(pdf)
	hash := hex.EncodeToString(digest[:])
	// A reprint of the same record version with the same template renders the
	// same document apart from its creation timestamp. It records its own
	// artifact row but shares the file already stored instead of adding a copy.
	blob, shared, err := s.reprintedBlob(r.Context(), plan, pdf)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if shared != "" {
		hash = shared
	} else if blob, err = s.v.Put(pdf); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "record.print", p, func(tx *sql.Tx) (any, error) {
		current, err := loadPreparedPrint(tx, r, p, s.e.Now())
		if err != nil {
			return nil, err
		}
		if current.fingerprint() != fingerprint {
			return nil, core.E("conflict", 409)
		}
		if shared != "" {
			// The shared file stays only while another artifact still references it.
			var held bool
			if err = tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM print_artifacts WHERE blob_key=? AND hash=?)", blob, hash).Scan(&held); err != nil {
				return nil, err
			}
			if !held {
				return nil, core.E("conflict", 409)
			}
		}
		artifact := Artifact{core.ID(), plan.PatientID, plan.RecordID, plan.Template.ID, plan.Template.Version, plan.RecordVersion, hash, core.Time(s.e.Now())}
		_, err = tx.ExecContext(r.Context(), "INSERT INTO print_artifacts(id,patient_id,record_id,template_id,template_version,record_version,hash,blob_key,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", artifact.ID, artifact.PatientID, artifact.RecordID, artifact.TemplateID, artifact.TemplateVersion, artifact.RecordVersion, artifact.Hash, blob, actor.ID, artifact.CreatedAt)
		return artifact, err
	})
}

// reprintedBlob returns the stored file and hash of the latest earlier print of
// the same record version and template when it matches pdf in everything but
// the PDF creation and modification dates.
func (s *Service) reprintedBlob(ctx context.Context, plan *preparedPrintPlan, pdf []byte) (string, string, error) {
	var blob, hash string
	err := s.e.DB.QueryRowContext(ctx, "SELECT blob_key,hash FROM print_artifacts WHERE record_id=? AND record_version=? AND template_id=? AND template_version=? ORDER BY created_at DESC,id DESC LIMIT 1", plan.RecordID, plan.RecordVersion, plan.Template.ID, plan.Template.Version).Scan(&blob, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", nil
	}
	if err != nil {
		return "", "", err
	}
	stored, err := s.v.Get(blob)
	if err != nil || !bytes.Equal(withoutPDFDates(stored), withoutPDFDates(pdf)) {
		// A missing or different earlier file is not an error: store this one.
		return "", "", nil
	}
	return blob, hash, nil
}

var pdfDates = regexp.MustCompile(`/(CreationDate|ModDate) \(D:[0-9]{14}\)`)

func withoutPDFDates(pdf []byte) []byte {
	return pdfDates.ReplaceAll(pdf, []byte("/$1 ()"))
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
	phone := printedPhone(clinic.Phone)
	var contacts []string
	for _, contact := range clinic.Phones {
		if strings.TrimSpace(contact.Number) == "" {
			continue
		}
		number := printedPhone(contact.Number)
		if len(contacts) == 0 {
			phone = number
		}
		line := number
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

// printedPhone keeps "+20 1012345678" in reading order inside right-to-left
// lines: left-to-right marks stop the code and number from swapping sides.
func printedPhone(number string) string {
	number = strings.TrimSpace(number)
	if number == "" {
		return ""
	}
	return "\u200e" + number + "\u200e"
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
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		var visible int
		query := "SELECT COUNT(*) FROM print_artifacts a JOIN records r ON r.id=a.record_id WHERE a.id=? AND a.patient_id=r.patient_id AND " + core.ExternalSavedRecord
		args := []any{r.PathValue("id")}
		if guardianRoute {
			query += " AND " + guardianArtifactVisibility + " AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=r.patient_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
			args = append(args, a.ID)
		}
		if err := tx.QueryRowContext(r.Context(), query, args...).Scan(&visible); err != nil {
			return err
		}
		if visible != 1 {
			return core.E("not_found", 404)
		}
		return nil
	})
	required := core.PermissionRequirements{"records.read|clinical.read"}
	if guardianRoute {
		// Guardian authority is intrinsic feature/binding access, not a staff
		// permission string. Session/feature and object visibility checks above
		// still run inside AuditAccess before disclosure.
		required = nil
	}
	if err := s.e.AuditAccess(ctx, a, required, nil, "data.download", "print-artifact:"+r.PathValue("id")); err != nil {
		core.Fail(w, r, err)
		return
	}
	binary(w, "application/pdf", "prescription.pdf", b)
}
func (s *Service) report(w http.ResponseWriter, r *http.Request) {
	if err := s.authorizeReport(r, false); err != nil {
		core.Fail(w, r, err)
		return
	}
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
	format := r.URL.Query().Get("format")
	// CSV stays machine-readable; every human-facing export joins date and time with the system separator.
	stampLayout := "2006-01-02" + core.DateTimeSeparator + "15:04:05"
	if format == "csv" {
		stampLayout = "2006-01-02 15:04:05"
	}
	for _, row := range data {
		for i, value := range row {
			if stamp, e := time.Parse(time.RFC3339Nano, value); e == nil {
				row[i] = stamp.In(zone).Format(stampLayout)
			}
		}
	}
	if len(data) > 10000 {
		core.Fail(w, r, core.E("report_too_large_narrow_dates", 422))
		return
	}
	var b []byte
	var media string
	if format == "csv" {
		b, media, err = exportReportCSV(title, heads, data)
	} else {
		b, media, err = Export(format, title, heads, data)
	}
	if err != nil {
		core.Fail(w, r, core.E("export_failed", 422))
		return
	}
	w.Header().Set("X-Report-Rows", strconv.Itoa(len(data)))
	if err := s.authorizeReport(r, true); err != nil {
		core.Fail(w, r, err)
		return
	}
	binary(w, media, "report."+format, b)
}
