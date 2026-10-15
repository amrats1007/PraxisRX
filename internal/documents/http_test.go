package documents

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type memoryVault map[string][]byte

func (v memoryVault) Put(b []byte) (string, error) {
	v["blob"] = append([]byte{}, b...)
	return "blob", nil
}
func (v memoryVault) Get(k string) ([]byte, error) {
	b, ok := v[k]
	if !ok {
		return nil, fmt.Errorf("missing blob")
	}
	return b, nil
}

type harness struct {
	t   *testing.T
	s   *Service
	m   *http.ServeMux
	key int
}

func fixture(t *testing.T) *harness {
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	e := core.New(db)
	for _, u := range []struct{ id, portal string }{{"staff", "staff"}, {"guardian", "guardian"}} {
		_, err = db.Exec("INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES(?,?,?,?,?,?)", u.id, u.portal, u.id, u.id, "unused", core.Now())
		if err != nil {
			t.Fatal(err)
		}
	}
	_, err = db.Exec("INSERT INTO patients(id,name,dob,gender,created_at) VALUES('patient','أحمد','2024-01-01','male',?)", core.Now())
	if err != nil {
		t.Fatal(err)
	}
	s := New(e, memoryVault{})
	m := http.NewServeMux()
	s.Register(m, func(p string, fn http.HandlerFunc) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a := core.ActorFrom(r.Context())
			allowed := false
			for _, permission := range strings.Split(p, "|") {
				allowed = allowed || a.Can(permission)
			}
			if a.ID == "" || (a.Portal == "staff" && !allowed) {
				core.Fail(w, r, core.E("forbidden", 403))
				return
			}
			fn(w, r)
		})
	})
	return &harness{t: t, s: s, m: m}
}
func (h *harness) call(portal, method, path string, body any) *httptest.ResponseRecorder {
	h.key++
	raw := []byte{}
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	r := httptest.NewRequest(method, "/api/v1/"+portal+"/"+path, bytes.NewReader(raw))
	r.Header.Set("Idempotency-Key", fmt.Sprint(h.key))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: portal, Portal: portal, Permissions: []string{"*"}}))
	w := httptest.NewRecorder()
	h.m.ServeHTTP(w, r)
	return w
}
func dataID(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	if w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	var out struct {
		Data struct {
			ID string `json:"id"`
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out.Data.ID
}
func TestPublicationRequiresPhysicalTestAndImmutablePublishedRevision(t *testing.T) {
	h := fixture(t)
	l := DefaultLayout()
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Rx", "body": l}))
	if w := h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 1}); w.Code != 409 {
		t.Fatalf("publish untested %d", w.Code)
	}
	if w := h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": false, "reason": "no"}); w.Code != 400 {
		t.Fatal("false physical confirmation accepted")
	}
	w := h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Printed and checked A5 positions"})
	if w.Code != 200 {
		t.Fatalf("test %d %s", w.Code, w.Body.String())
	}
	if w = h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 1}); w.Code != 409 {
		t.Fatal("stale draft accepted")
	}
	if w = h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}); w.Code != 200 {
		t.Fatalf("publication %s", w.Body.String())
	}
	var reason string
	if err := h.s.e.DB.QueryRow("SELECT test_reason FROM print_templates WHERE id=?", id).Scan(&reason); err != nil || !strings.Contains(reason, "Printed") {
		t.Fatalf("test affirmation lost: %v %s", err, reason)
	}
	if w = h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 3, "printed": true, "reason": "rewrite"}); w.Code != 409 {
		t.Fatal("published state mutated")
	}
	newID := dataID(t, h.call("staff", "POST", "print-templates/"+id+"/draft", map[string]any{"version": 3, "name": "revision", "body": l}))
	if newID == id {
		t.Fatal("published row reused")
	}
}

func TestSavedClinicMultilineFieldsAndAllPhonesReachPreviewAndIssuedPDF(t *testing.T) {
	h := fixture(t)
	clinic := map[string]any{"nameAr": "عيادة الاختبار", "nameEn": "Synthetic clinic", "specialtyAr": "طب الأطفال\nصحة الطفل", "specialtyEn": "Pediatrics\nChild health", "address": "First street\r\nSecond floor", "addressEn": "Clinic Street\nEnglish address", "phone": "+201000000001", "phones": []map[string]string{{"number": "+201000000001", "kind": "mobile", "label": "Reception"}, {"number": "0220000002", "kind": "landline", "label": "Office"}, {"number": "+201000000003", "kind": "whatsapp", "label": "Messages"}}}
	if _, err := h.s.e.DB.Exec("INSERT INTO settings(key,value,updated_at) VALUES('clinic',?,?)", core.JSON(clinic), core.Now()); err != nil {
		t.Fatal(err)
	}
	l := DefaultLayout()
	for i, key := range []string{"specialtyAr", "address", "phones", "addressEn"} {
		l.Fields = append(l.Fields, Field{ID: "clinic-" + key, Key: key, X: 8, Y: 8 + float64(i)*35, Width: 132, Height: 35, Font: "Amiri", FontSize: 10, Alignment: "right", RTL: true, Visible: true})
	}
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Clinic multiline", "body": l}))
	preview := h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": l, "values": map[string]string{}, "format": "svg"})
	if preview.Code != 200 {
		t.Fatalf("preview %d %s", preview.Code, preview.Body.String())
	}
	for _, line := range []string{"طب الأطفال", "صحة الطفل", "First street", "Second floor", "Clinic Street", "English address", "Reception: +201000000001", "Office: 0220000002", "Messages: +201000000003"} {
		if !strings.Contains(preview.Body.String(), `aria-label="`+line+`"`) {
			t.Fatalf("saved clinic preview line missing: %s", line)
		}
	}
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	if _, err := h.s.e.DB.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('clinic-print','patient','prescription','{}','signed','staff',?,'staff',?)", core.Now(), core.Now()); err != nil {
		t.Fatal(err)
	}
	artifact := dataID(t, h.call("staff", "POST", "records/clinic-print/print", map[string]any{"templateId": id}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	for _, line := range []string{"طب الأطفال", "صحة الطفل", "First street", "Second floor", "Clinic Street", "English address", "Reception: +201000000001", "Office: 0220000002", "Messages: +201000000003"} {
		if pdf.Code != 200 || !bytes.Contains(pdf.Body.Bytes(), []byte("/ActualText <FEFF"+utf16hex(line)+">")) {
			t.Fatalf("issued PDF line missing: %s (%d)", line, pdf.Code)
		}
	}
}
func TestGuardianArtifactAccessRechecksRestrictionAndRevokedBinding(t *testing.T) {
	h := fixture(t)
	l := DefaultLayout()
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Rx", "body": l}))
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "A5 paper checked"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	_, err := h.s.e.DB.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('record','patient','prescription','{}','signed','staff',?,'staff',?)", core.Now(), core.Now())
	if err != nil {
		t.Fatal(err)
	}
	artifact := dataID(t, h.call("staff", "POST", "records/record/print", map[string]any{"templateId": id}))
	if w := h.call("guardian", "GET", "print-artifacts/"+artifact, nil); w.Code != 404 {
		t.Fatalf("unbound %d", w.Code)
	}
	_, err = h.s.e.DB.Exec("INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding','guardian','patient','father','staff',?,'checked')", core.Now())
	if err != nil {
		t.Fatal(err)
	}
	if w := h.call("guardian", "GET", "print-artifacts/"+artifact, nil); w.Code != 200 || !bytes.HasPrefix(w.Body.Bytes(), []byte("%PDF-")) {
		t.Fatalf("bound %d", w.Code)
	}
	if w := h.call("guardian", "GET", "print-artifacts?recordId=record", nil); w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(artifact)) || bytes.Contains(w.Body.Bytes(), []byte("blob")) {
		t.Fatalf("issued artifact discovery %d %s", w.Code, w.Body.String())
	}
	h.s.e.DB.Exec("UPDATE records SET restricted=1 WHERE id='record'")
	if w := h.call("guardian", "GET", "print-artifacts/"+artifact, nil); w.Code != 404 {
		t.Fatal("restricted record exposed")
	}
	if w := h.call("guardian", "GET", "print-artifacts?patientId=patient", nil); w.Code != 200 || bytes.Contains(w.Body.Bytes(), []byte(artifact)) {
		t.Fatalf("restricted discovery exposed %d %s", w.Code, w.Body.String())
	}
	h.s.e.DB.Exec("UPDATE records SET restricted=0 WHERE id='record'")
	h.s.e.DB.Exec("UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	if w := h.call("guardian", "GET", "print-artifacts/"+artifact, nil); w.Code != 404 {
		t.Fatal("revoked binding exposed")
	}
	if w := h.call("guardian", "GET", "print-artifacts?recordId=record", nil); w.Code != 200 || bytes.Contains(w.Body.Bytes(), []byte(artifact)) {
		t.Fatal("revoked artifact discovery exposed")
	}
}
func TestExportsAreStructuredOOXMLWithLiteralFormulaText(t *testing.T) {
	for _, format := range []string{"docx", "xlsx"} {
		b, _, err := Export(format, "Title", []string{"Patient", "Value"}, [][]string{{"أحمد", "=1+1"}})
		if err != nil {
			t.Fatal(err)
		}
		z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
		if err != nil {
			t.Fatal(err)
		}
		var content string
		for _, f := range z.File {
			if strings.HasSuffix(f.Name, "document.xml") || strings.HasSuffix(f.Name, "sharedStrings.xml") || strings.HasSuffix(f.Name, "sheet1.xml") {
				r, _ := f.Open()
				v, _ := io.ReadAll(r)
				r.Close()
				content += string(v)
			}
		}
		if !strings.Contains(content, "أحمد") || !strings.Contains(content, "=1+1") {
			t.Fatal("logical content absent")
		}
		if !strings.Contains(content, "Title") {
			t.Fatal("export title/context absent")
		}
		if strings.Contains(content, "<f>") {
			t.Fatal("formula injection")
		}
		if format == "docx" && (!strings.Contains(content, "<w:tbl>") || !strings.Contains(content, "w:bidi")) {
			t.Fatal("native bidi table absent")
		}
	}
}
func TestGrowthActivationRejectsUnvalidatedPack(t *testing.T) {
	h := fixture(t)
	p := PackInput{Name: "Synthetic test only", Reference: "WHO", Version: "test", SourceURL: "https://example.com/independent-fixtures", Data: GrowthData{Tables: []LMSTable{{Sex: "male", Metric: "weight", AgeUnit: "days", Unit: "kg", Posture: "none", Rows: []LMSRow{{Age: 0, L: 1, M: 10, S: .1}, {Age: 730, L: 1, M: 10, S: .1}}}}}, Fixtures: []Golden{{Sex: "male", Metric: "weight", Posture: "none", Age: 10, Value: 10, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "weight", Posture: "none", Age: 20, Value: 11, Z: 1, Tolerance: .001}}}
	p.Fixtures = append(p.Fixtures, Golden{Sex: "male", Metric: "weight", Posture: "none", Age: 30, Value: 6, Z: -4, Tolerance: .001}, Golden{Sex: "male", Metric: "weight", Posture: "none", Age: 30, Value: 14, Z: 4, Tolerance: .001})
	p.Checksum = p.Data.Checksum()
	id := dataID(t, h.call("staff", "POST", "growth-packs", p))
	if w := h.call("staff", "POST", "growth-packs/"+id+"/activate", map[string]string{"checksum": p.Checksum}); w.Code != 409 {
		t.Fatal("unvalidated activation")
	}
	if w := h.call("staff", "POST", "growth-packs/"+id+"/validate", map[string]string{"checksum": p.Checksum}); w.Code != 200 {
		t.Fatalf("validation %s", w.Body.String())
	}
	if w := h.call("staff", "POST", "growth-packs/"+id+"/activate", map[string]string{"checksum": p.Checksum}); w.Code != 200 {
		t.Fatalf("activation %s", w.Body.String())
	}
}
func TestPrescriptionCannotSilentlyOmitEnteredMedicine(t *testing.T) {
	h := fixture(t)
	l := DefaultLayout()
	l.Fields = l.Fields[:4]
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Header only", "body": l}))
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "physical header printed"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	_, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('rx','patient','prescription','{"medicines":[{"name":"Amoxicillin","amount":5,"unit":"ml","schedule":"twice daily"}]}','signed','staff',?,'staff',?)`, core.Now(), core.Now())
	if err != nil {
		t.Fatal(err)
	}
	if w := h.call("staff", "POST", "records/rx/print", map[string]any{"templateId": id}); w.Code != 422 {
		t.Fatalf("medicine omitted: %d %s", w.Code, w.Body.String())
	}
}
func TestReportDateRangeUsesActualDatabaseAndCairoCivilDates(t *testing.T) {
	h := fixture(t)
	_, err := h.s.e.DB.Exec("INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('in','patient','cash',12345,'staff','2026-10-05T22:00:00Z'),('out','patient','cash',999,'staff','2026-10-05T18:00:00Z')")
	if err != nil {
		t.Fatal(err)
	}
	w := h.call("staff", "GET", "reports/export?format=xlsx&report=payments&from=2026-10-06&to=2026-10-06", nil)
	if w.Code != 200 || w.Header().Get("X-Report-Rows") != "1" {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if w := h.call("staff", "GET", "reports/export?format=pdf&report=payments&from=2020-01-01&to=2026-01-01", nil); w.Code != 400 {
		t.Fatal("unbounded dates accepted")
	}
}
func TestGrowthUsesTypedMeasurementsChronologicalBirthdayAndOptionalMetricGate(t *testing.T) {
	h := fixture(t)
	for _, ref := range []string{"WHO", "CDC"} {
		minAge, maxAge := 0.0, 730.0
		if ref == "CDC" {
			minAge, maxAge = 731, 1500
		}
		p := PackInput{Name: "Synthetic fixture only", Reference: ref, Version: "1", SourceURL: "https://example.com/fixture", Data: GrowthData{Tables: []LMSTable{{Sex: "male", Metric: "weight", AgeUnit: "days", Unit: "kg", Posture: "none", Rows: []LMSRow{{Age: minAge, L: 1, M: 10, S: .1}, {Age: maxAge, L: 1, M: 10, S: .1}}}}}, Fixtures: []Golden{{Sex: "male", Metric: "weight", Posture: "none", Age: minAge, Value: 10, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "weight", Posture: "none", Age: maxAge, Value: 11, Z: 1, Tolerance: .001}}}
		if ref == "WHO" {
			p.Fixtures = append(p.Fixtures, Golden{Sex: "male", Metric: "weight", Posture: "none", Age: 30, Value: 6, Z: -4, Tolerance: .001}, Golden{Sex: "male", Metric: "weight", Posture: "none", Age: 30, Value: 14, Z: 4, Tolerance: .001})
		}
		p.Checksum = p.Data.Checksum()
		id := dataID(t, h.call("staff", "POST", "growth-packs", p))
		for _, action := range []string{"validate", "activate"} {
			w := h.call("staff", "POST", "growth-packs/"+id+"/"+action, map[string]string{"checksum": p.Checksum})
			if w.Code != 200 {
				t.Fatalf("%s %s", action, w.Body.String())
			}
		}
	}
	for i, stamp := range []string{"2025-12-31T09:00:00Z", "2026-01-01T09:00:00Z"} {
		_, err := h.s.e.DB.Exec("INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES(?,'patient','examination','normal',?,?,1,'[]',?,?)", fmt.Sprint(i), stamp, stamp, core.JSON(map[string]any{"weight": Observation{Value: 11, Unit: "kg", MeasuredAt: stamp}, "headCircumference": Observation{Value: 40, Unit: "cm", MeasuredAt: stamp}}), stamp)
		if err != nil {
			t.Fatal(err)
		}
	}
	w := h.call("staff", "GET", "patients/patient/growth", nil)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var out struct {
		Data struct {
			Points []GrowthPoint `json:"points"`
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	weight := []GrowthPoint{}
	for _, p := range out.Data.Points {
		if p.Metric == "weight" {
			weight = append(weight, p)
		} else if p.Metric == "headCircumference" && p.Unavailable != "optional_metric_disabled" {
			t.Fatalf("optional metric %s", p.Unavailable)
		}
	}
	if len(weight) != 2 || weight[0].Reference != "WHO" || weight[1].Reference != "CDC" || weight[0].Z == nil || weight[1].Z == nil {
		t.Fatalf("wrong reference %+v", weight)
	}
}
func TestWeightForLengthEndpointRequiresActualRecumbentLength(t *testing.T) {
	h := fixture(t)
	table := LMSTable{Sex: "male", Metric: "weightForLength", Axis: "lengthCm", Unit: "kg", Posture: "recumbent", Rows: []LMSRow{{Length: 45, L: 1, M: 3, S: .1}, {Length: 110, L: 1, M: 18, S: .1}}}
	pack := PackInput{Name: "Synthetic endpoint fixture only", Reference: "WHO", Version: "1", SourceURL: "https://example.com/fixtures", Data: GrowthData{Tables: []LMSTable{table}}, Fixtures: []Golden{{Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 45, Value: 3, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 110, Value: 19.8, Z: 1, Tolerance: .001}}}
	pack.Fixtures = append(pack.Fixtures, Golden{Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 110, Value: 10.8, Z: -4, Tolerance: .001}, Golden{Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 110, Value: 25.2, Z: 4, Tolerance: .001})
	pack.Checksum = pack.Data.Checksum()
	id := dataID(t, h.call("staff", "POST", "growth-packs", pack))
	for _, action := range []string{"validate", "activate"} {
		if w := h.call("staff", "POST", "growth-packs/"+id+"/"+action, map[string]string{"checksum": pack.Checksum}); w.Code != 200 {
			t.Fatalf("%s %s", action, w.Body.String())
		}
	}
	stamp := "2025-01-01T09:00:00Z"
	measurements := map[string]any{"weight": Observation{Value: 10.5, Unit: "kg", MeasuredAt: stamp}, "height": Observation{Value: 77.5, Unit: "cm", MeasuredAt: stamp, Posture: "recumbent"}}
	_, err := h.s.e.DB.Exec("INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES('wfl','patient','examination','normal',?,?,1,'[]',?,?)", stamp, stamp, core.JSON(measurements), stamp)
	if err != nil {
		t.Fatal(err)
	}
	readPoint := func() GrowthPoint {
		w := h.call("staff", "GET", "patients/patient/growth", nil)
		var out struct {
			Data struct {
				Points []GrowthPoint `json:"points"`
			}
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
			t.Fatal(w.Body.String())
		}
		for _, p := range out.Data.Points {
			if p.Metric == "weightForLength" {
				return p
			}
		}
		t.Fatal("missing composite metric")
		return GrowthPoint{}
	}
	point := readPoint()
	if point.Z == nil || *point.Z != 0 || point.Axis != "lengthCm" || point.LengthCm == nil || *point.LengthCm != 77.5 {
		t.Fatalf("composite LMS %+v", point)
	}
	measurements["height"] = Observation{Value: 77.5, Unit: "cm", MeasuredAt: stamp, Posture: "standing"}
	h.s.e.DB.Exec("UPDATE visits SET observations=? WHERE id='wfl'", core.JSON(measurements))
	if point = readPoint(); point.Z != nil || point.Unavailable != "matching_recumbent_length_required" {
		t.Fatal("standing length silently converted")
	}
}
func TestGuardianArtifactCannotBypassRestrictedSourceRecord(t *testing.T) {
	h := fixture(t)
	template := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Rx", "body": DefaultLayout()}))
	h.call("staff", "POST", "print-templates/"+template+"/test", map[string]any{"version": 1, "printed": true, "reason": "physical test"})
	h.call("staff", "POST", "print-templates/"+template+"/publish", map[string]any{"version": 2})
	_, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,restricted,signed_by,signed_at,created_by,created_at) VALUES('restricted-source','patient','prescription','{}','signed',1,'staff',?,'staff',?)`, core.Now(), core.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,source_id,signed_by,signed_at,created_by,created_at) VALUES('amendment','patient','prescription','{}','signed','restricted-source','staff',?,'staff',?)`, core.Now(), core.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = h.s.e.DB.Exec("INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('b','guardian','patient','father','staff',?,'verified')", core.Now())
	if err != nil {
		t.Fatal(err)
	}
	artifact := dataID(t, h.call("staff", "POST", "records/amendment/print", map[string]any{"templateId": template}))
	if w := h.call("guardian", "GET", "print-artifacts/"+artifact, nil); w.Code != 404 {
		t.Fatal("restricted source bypassed")
	}
}
func TestCurrentGrowthReferenceUsesCairoBirthday(t *testing.T) {
	h := fixture(t)
	h.s.e.Now = func() time.Time { return time.Date(2025, 12, 31, 22, 30, 0, 0, time.UTC) }
	w := h.call("staff", "GET", "patients/patient/growth", nil)
	var out struct {
		Data struct {
			Reference string `json:"currentReference"`
		}
	}
	if json.Unmarshal(w.Body.Bytes(), &out) != nil || out.Data.Reference != "CDC" {
		t.Fatal("birthday must use clinic civil day: " + w.Body.String())
	}
}

func TestPrescriptionPaperUsesCairoDateWithoutRewritingSignature(t *testing.T) {
	h := fixture(t)
	template := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Rx", "body": DefaultLayout()}))
	h.call("staff", "POST", "print-templates/"+template+"/test", map[string]any{"version": 1, "printed": true, "reason": "physical test"})
	h.call("staff", "POST", "print-templates/"+template+"/publish", map[string]any{"version": 2})
	stamp := "2026-10-06T21:31:00Z"
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('cairo-rx','patient','prescription','{}','signed','staff',?,'staff',?)`, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	id := dataID(t, h.call("staff", "POST", "records/cairo-rx/print", map[string]any{"templateId": template}))
	pdf := h.call("staff", "GET", "print-artifacts/"+id, nil)
	if pdf.Code != 200 || !bytes.Contains(pdf.Body.Bytes(), []byte(utf16hex("2026-10-07 00:31"))) {
		t.Fatal("paper date is not Cairo civil time")
	}
	var signed string
	if err := h.s.e.DB.QueryRow("SELECT signed_at FROM records WHERE id='cairo-rx'").Scan(&signed); err != nil || signed != stamp {
		t.Fatal("signature metadata rewritten")
	}
}

func TestMergedGrowthRetainsSourceObservationProvenance(t *testing.T) {
	h := fixture(t)
	stamp := "2025-01-02T10:00:00Z"
	if _, err := h.s.e.DB.Exec("INSERT INTO patients(id,name,dob,gender,canonical_id,created_at) VALUES('source','Source','2024-01-02','male','patient',?)", stamp); err != nil {
		t.Fatal(err)
	}
	if _, err := h.s.e.DB.Exec("INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES('source-visit','source','examination','normal',?,?,1,'[]',?,?)", stamp, stamp, core.JSON(map[string]any{"weight": Observation{Value: 10, Unit: "kg", MeasuredAt: stamp}}), stamp); err != nil {
		t.Fatal(err)
	}
	w := h.call("staff", "GET", "patients/patient/growth", nil)
	var out struct {
		Data struct {
			Points []map[string]any `json:"points"`
		}
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || len(out.Data.Points) == 0 {
		t.Fatal(w.Body.String())
	}
	var sourceNumber string
	if err := h.s.e.DB.QueryRow(`SELECT CAST(number AS TEXT) FROM patient_numbers WHERE patient_id='source'`).Scan(&sourceNumber); err != nil {
		t.Fatal(err)
	}
	for _, p := range out.Data.Points {
		if p["sourcePatientId"] != "source" || p["sourcePatientNumber"] != sourceNumber || p["sourceDob"] != "2024-01-02" || p["pointId"] != "source-visit:"+p["metric"].(string) || p["ageDays"] != float64(367) {
			t.Fatalf("missing source/canonical-age provenance: %+v", p)
		}
	}
}

func TestExpandedReportExportsUseRealSourcesAndGenuineFormats(t *testing.T) {
	h := fixture(t)
	h.s.e.Now = func() time.Time { return time.Date(2026, 10, 6, 12, 0, 0, 0, time.UTC) }
	stamp := "2026-10-05T21:00:00.5Z" // first Cairo civil-day second, fractional precision
	_, err := h.s.e.DB.Exec("INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES('receipt','patient','cash',10000,'staff',?)", stamp)
	if err != nil {
		t.Fatal(err)
	}
	_, err = h.s.e.DB.Exec("INSERT INTO refunds(id,payment_id,amount_minor,reason,status,requested_by,executed_by,executed_at,created_at) VALUES('refund','receipt',1000,'patient refund','executed','staff','staff',?,?)", stamp, stamp)
	if err != nil {
		t.Fatal(err)
	}
	_, err = h.s.e.DB.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('diagnosis','patient','clinical','{\"diagnosis\":\"التهاب الحلق\"}','signed','staff',?,'staff',?)", stamp, stamp)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"no-shows", "refunds", "outstanding", "diagnoses", "vaccinations", "inventory", "stock-movements", "discrepancies", "workload", "patient-volume", "queue", "allocations"} {
		for _, format := range []string{"pdf", "docx", "xlsx"} {
			w := h.call("staff", "GET", "reports/export?format="+format+"&report="+name+"&from=2026-10-06&to=2026-10-06", nil)
			if w.Code != 200 {
				t.Fatalf("%s/%s: %d %s", name, format, w.Code, w.Body.String())
			}
			prefix := "PK"
			if format == "pdf" {
				prefix = "%PDF-"
			}
			if !bytes.HasPrefix(w.Body.Bytes(), []byte(prefix)) {
				t.Fatalf("%s/%s is not genuine format", name, format)
			}
			if name == "diagnoses" && format == "docx" {
				z, _ := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
				found := false
				for _, f := range z.File {
					if f.Name == "word/document.xml" {
						r, _ := f.Open()
						b, _ := io.ReadAll(r)
						r.Close()
						found = bytes.Contains(b, []byte("التهاب الحلق"))
					}
				}
				if !found {
					t.Fatal("actual fractional-second signed diagnosis omitted")
				}
			}
			if name == "refunds" && w.Header().Get("X-Report-Rows") != "1" {
				t.Fatal("executed refund omitted at fractional second boundary")
			}
		}
	}
}

func TestGuardianTimelineExportRechecksVisibilityAndPreservesLongContent(t *testing.T) {
	h := fixture(t)
	stamp := "2026-10-06T09:00:00Z"
	h.s.e.DB.Exec("INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding','guardian','patient','father','staff',?,'checked')", stamp)
	tail := "FINAL CLINICIAN INSTRUCTION"
	body := map[string]any{"instructions": strings.Repeat("Complete entered clinical note. ", 35) + tail, "medicines": []any{map[string]any{"name": "Medicine", "amount": 5, "unit": "ml", "schedule": "twice daily", "specialInstruction": "EXTRA ENTERED MEDICINE FIELD"}}}
	_, err := h.s.e.DB.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('visible','patient','prescription',?,'signed','staff',?,'staff',?),('hidden','patient','clinical','{\"diagnosis\":\"RESTRICTED CLINICAL VALUE\"}','signed','staff',?,'staff',?),('draft','patient','clinical','{\"diagnosis\":\"DRAFT CLINICAL VALUE\"}','draft',NULL,NULL,'staff',?)", core.JSON(body), stamp, stamp, stamp, stamp, stamp)
	if err != nil {
		t.Fatal(err)
	}
	h.s.e.DB.Exec("UPDATE records SET restricted=1 WHERE id='hidden'")
	for _, format := range []string{"pdf", "docx", "xlsx"} {
		w := h.call("guardian", "GET", "records/export?patientId=patient&from=2026-10-06&to=2026-10-06&format="+format, nil)
		if w.Code != 200 {
			t.Fatalf("timeline %s %d %s", format, w.Code, w.Body.String())
		}
		if format == "docx" {
			z, _ := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
			for _, f := range z.File {
				if f.Name == "word/document.xml" {
					r, _ := f.Open()
					b, _ := io.ReadAll(r)
					r.Close()
					if !bytes.Contains(b, []byte(tail)) || !bytes.Contains(b, []byte("EXTRA ENTERED MEDICINE FIELD")) {
						t.Fatal("clinical fields truncated")
					}
					if bytes.Contains(b, []byte("RESTRICTED CLINICAL VALUE")) || bytes.Contains(b, []byte("DRAFT CLINICAL VALUE")) {
						t.Fatal("private timeline exported")
					}
				}
			}
		}
	}
	h.s.e.DB.Exec("UPDATE bindings SET revoked_at=? WHERE id='binding'", stamp)
	if w := h.call("guardian", "GET", "records/export?patientId=patient&from=2026-10-06&to=2026-10-06&format=pdf", nil); w.Code != 404 {
		t.Fatal("revoked timeline exported")
	}
}

func TestGrowthRequiresClinicalReadAndPrintersSeePublishedTemplatesOnly(t *testing.T) {
	h := fixture(t)
	l := DefaultLayout()
	draft := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Private draft", "body": l}))
	published := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Published Rx", "body": l}))
	h.call("staff", "POST", "print-templates/"+published+"/test", map[string]any{"version": 1, "printed": true, "reason": "physical print inspected"})
	h.call("staff", "POST", "print-templates/"+published+"/publish", map[string]any{"version": 2})
	call := func(path, permission string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "/api/v1/staff/"+path, nil)
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{permission}}))
		w := httptest.NewRecorder()
		h.m.ServeHTTP(w, r)
		return w
	}
	if w := call("patients/patient/growth", "patients.read"); w.Code != 403 {
		t.Fatalf("registry-only growth leak: %d", w.Code)
	}
	if w := call("patients/patient/growth", "clinical.read"); w.Code != 200 {
		t.Fatalf("clinical reader denied: %d %s", w.Code, w.Body.String())
	}
	if w := call("print-templates", "records.print"); w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(published)) || bytes.Contains(w.Body.Bytes(), []byte(draft)) {
		t.Fatalf("delegated printer projection %d %s", w.Code, w.Body.String())
	}
	if w := call("print-templates", "printing.manage"); w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(draft)) {
		t.Fatal("editor cannot see drafts")
	}
}
