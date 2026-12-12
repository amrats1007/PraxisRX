package documents

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

type savedPrescriptionVault map[string][]byte

func (v savedPrescriptionVault) Put(body []byte) (string, error) {
	key := fmt.Sprintf("saved-pdf-%d", len(v)+1)
	v[key] = append([]byte{}, body...)
	return key, nil
}

func (v savedPrescriptionVault) Get(key string) ([]byte, error) {
	body, ok := v[key]
	if !ok {
		return nil, fmt.Errorf("missing saved PDF")
	}
	return body, nil
}

func savedPrescriptionRequest(h *harness, permissions []string, method, path string, body any) *httptest.ResponseRecorder {
	h.t.Helper()
	h.key++
	raw, _ := json.Marshal(body)
	r := httptest.NewRequest(method, "/api/v1/staff/"+path, bytes.NewReader(raw))
	r.Header.Set("Idempotency-Key", fmt.Sprintf("saved-rx-%d", h.key))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: permissions}))
	w := httptest.NewRecorder()
	h.m.ServeHTTP(w, r)
	return w
}

func TestSavedPrescriptionPrintsWithoutSigningAndRetainsEachSnapshot(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	template := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Saved prescription", "body": DefaultLayout()}))
	dataID(t, h.call("staff", "POST", "print-templates/"+template+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+template+"/publish", map[string]any{"version": 2}))
	permissions := []string{"clinical.read", "records.print"}
	if _, err := h.s.e.DB.Exec(`UPDATE users SET name='Saved prescriber',permissions=? WHERE id='staff'`, core.JSON(permissions)); err != nil {
		t.Fatal(err)
	}
	body := `{"medicines":[{"name":"Initial medicine","amount":5,"unit":"ml","schedule":"Every 8 hours"}]}`
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('saved-rx','patient','prescription',?,'saved','staff','2026-10-20T08:00:00Z')`, body); err != nil {
		t.Fatal(err)
	}
	var recordVersion int64 = 1
	print := func() *httptest.ResponseRecorder {
		return savedPrescriptionRequest(h, permissions, "POST", "records/saved-rx/print", map[string]any{"templateId": template, "version": recordVersion})
	}
	if w := savedPrescriptionRequest(h, permissions, "POST", "records/saved-rx/print", map[string]any{"templateId": template}); w.Code != 400 {
		t.Fatalf("saved prescription printed without a version: %d %s", w.Code, w.Body.String())
	}
	first := dataID(t, print())
	pdf := savedPrescriptionRequest(h, permissions, "GET", "print-artifacts/"+first, nil)
	if pdf.Code != 200 || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("Saved prescriber"))) {
		t.Fatalf("saved author context missing: %d %s", pdf.Code, pdf.Body.String())
	}
	original := append([]byte{}, pdf.Body.Bytes()...)
	if _, err := h.s.e.DB.Exec(`UPDATE records SET body=?,version=version+1 WHERE id='saved-rx'`, `{"medicines":[{"name":"Updated medicine","amount":10,"unit":"ml","schedule":"Every 12 hours"}]}`); err != nil {
		t.Fatal(err)
	}
	if w := print(); w.Code != 409 {
		t.Fatalf("stale saved version printed: %d %s", w.Code, w.Body.String())
	}
	recordVersion = 2
	second := dataID(t, print())
	updated := savedPrescriptionRequest(h, permissions, "GET", "print-artifacts/"+second, nil)
	old := savedPrescriptionRequest(h, permissions, "GET", "print-artifacts/"+first, nil)
	if updated.Code != 200 || old.Code != 200 || !bytes.Equal(original, old.Body.Bytes()) || bytes.Equal(original, updated.Body.Bytes()) {
		t.Fatal("printing a saved revision changed an earlier PDF")
	}
	var status string
	var signatures, firstVersion, secondVersion int
	if err := h.s.e.DB.QueryRow(`SELECT status,COALESCE(signed_by,'')<>'' OR COALESCE(signed_at,'')<>'' FROM records WHERE id='saved-rx'`).Scan(&status, &signatures); err != nil {
		t.Fatal(err)
	}
	if err := h.s.e.DB.QueryRow(`SELECT record_version FROM print_artifacts WHERE id=?`, first).Scan(&firstVersion); err != nil {
		t.Fatal(err)
	}
	if err := h.s.e.DB.QueryRow(`SELECT record_version FROM print_artifacts WHERE id=?`, second).Scan(&secondVersion); err != nil {
		t.Fatal(err)
	}
	if status != "saved" || signatures != 0 || firstVersion != 1 || secondVersion != 2 {
		t.Fatalf("unexpected signature/version changes: %s %d %d %d", status, signatures, firstVersion, secondVersion)
	}
	for _, denied := range [][]string{{"clinical.read"}, {"records.print"}} {
		if w := savedPrescriptionRequest(h, denied, "POST", "records/saved-rx/print", map[string]any{"templateId": template}); w.Code != 403 {
			t.Fatalf("print/read permissions missing: %v -> %d", denied, w.Code)
		}
	}
	if _, err := h.s.e.DB.Exec(`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('saved-binding','guardian','patient','parent','staff','2026-10-20T08:00:00Z','Synthetic binding')`); err != nil {
		t.Fatal(err)
	}
	if w := h.call("guardian", "GET", "print-artifacts/"+first, nil); w.Code != 200 {
		t.Fatalf("saved record artifact unavailable to bound guardian: %d", w.Code)
	}
	for _, record := range []struct{ id, kind, status string }{{"unsigned-note", "note", "draft"}, {"retired-rx", "prescription", "superseded"}, {"missing-signature", "prescription", "signed"}} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES(?,'patient',?,'{}',?,'staff','2026-10-20T08:00:00Z')`, record.id, record.kind, record.status); err != nil {
			t.Fatal(err)
		}
		if w := savedPrescriptionRequest(h, permissions, "POST", "records/"+record.id+"/print", map[string]any{"templateId": template}); w.Code != 409 {
			t.Fatalf("non-printable record accepted: %s -> %d %s", record.id, w.Code, w.Body.String())
		}
	}
	if _, err := h.s.e.DB.Exec(`UPDATE print_templates SET status='draft' WHERE id=?`, template); err != nil {
		t.Fatal(err)
	}
	if w := print(); w.Code != 409 || !bytes.Contains(w.Body.Bytes(), []byte("published_template_required")) {
		t.Fatalf("unpublished template accepted: %d %s", w.Code, w.Body.String())
	}
}

func TestIssuedSavedArtifactSurvivesSupersessionAndRechecksGuardianRestrictions(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	for _, statement := range []struct {
		query string
		args  []any
	}{
		{`INSERT INTO print_templates(id,name,body,status,created_at) VALUES('saved-template','Saved',?,'published','2026-10-20T08:00:00Z')`, []any{core.JSON(DefaultLayout())}},
		{`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('original-saved','patient','prescription','{}','saved','staff','2026-10-20T08:00:00Z')`, nil},
		{`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('history-binding','guardian','patient','parent','staff','2026-10-20T08:00:00Z','Synthetic binding')`, nil},
	} {
		if _, err := h.s.e.DB.Exec(statement.query, statement.args...); err != nil {
			t.Fatal(err)
		}
	}
	artifact := dataID(t, h.call("staff", "POST", "records/original-saved/print", map[string]any{"templateId": "saved-template", "version": 1}))
	path := "print-artifacts/" + artifact
	original := h.call("guardian", "GET", path, nil)
	if original.Code != 200 {
		t.Fatalf("saved artifact missing: %d", original.Code)
	}
	if _, err := h.s.e.DB.Exec(`UPDATE records SET status='superseded' WHERE id='original-saved'; INSERT INTO records(id,patient_id,kind,body,status,source_id,created_by,created_at) VALUES('replacement-saved','patient','prescription','{}','saved','original-saved','staff','2026-10-21T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	retained := h.call("guardian", "GET", path, nil)
	if retained.Code != 200 || !bytes.Equal(original.Body.Bytes(), retained.Body.Bytes()) {
		t.Fatal("issued snapshot lost after supersession")
	}
	listed := h.call("guardian", "GET", "print-artifacts?patientId=patient", nil)
	if listed.Code != 200 || !bytes.Contains(listed.Body.Bytes(), []byte(artifact)) {
		t.Fatal("issued snapshot no longer listed")
	}
	if _, err := h.s.e.DB.Exec(`UPDATE records SET restricted=1 WHERE id='original-saved'`); err != nil {
		t.Fatal(err)
	}
	if got := h.call("guardian", "GET", path, nil); got.Code != 404 {
		t.Fatalf("restriction bypass: %d", got.Code)
	}
	if got := h.call("staff", "GET", path, nil); got.Code != 200 {
		t.Fatalf("staff snapshot lost: %d", got.Code)
	}
	if _, err := h.s.e.DB.Exec(`UPDATE records SET restricted=0 WHERE id='original-saved'; UPDATE bindings SET revoked_at='now' WHERE id='history-binding'`); err != nil {
		t.Fatal(err)
	}
	if got := h.call("guardian", "GET", path, nil); got.Code != 404 {
		t.Fatalf("revoked binding bypass: %d", got.Code)
	}
}
