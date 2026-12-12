package documents

import (
	"bytes"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPrescriptionPaperImageIsPrivateAndValidated(t *testing.T) {
	h := fixture(t)
	var pngData bytes.Buffer
	png.Encode(&pngData, image.NewRGBA(image.Rect(0, 0, 20, 30)))
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, _ := writer.CreateFormFile("file", "paper.png")
	part.Write(pngData.Bytes())
	writer.Close()
	r := httptest.NewRequest("POST", "/api/v1/staff/print-paper-assets", &body)
	r.Header.Set("Content-Type", writer.FormDataContentType())
	r.Header.Set("Idempotency-Key", "paper-upload")
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"printing.manage"}}))
	w := httptest.NewRecorder()
	h.m.ServeHTTP(w, r)
	id := dataID(t, w)
	if got := h.call("staff", "GET", "print-paper-assets/"+id, nil); got.Code != 200 || !bytes.Equal(got.Body.Bytes(), pngData.Bytes()) {
		t.Fatal(got.Code)
	}
	denied := httptest.NewRequest("GET", "/api/v1/staff/print-paper-assets/"+id, nil)
	denied = denied.WithContext(core.WithActor(denied.Context(), core.Actor{ID: "guardian", Portal: "guardian", Permissions: []string{"*"}}))
	out := httptest.NewRecorder()
	h.m.ServeHTTP(out, denied)
	if out.Code != 403 {
		t.Fatal(out.Code)
	}
}
func TestPreprintedPrescriptionRendersOnlyClinicalContent(t *testing.T) {
	h := fixture(t)
	layout := map[string]any{"widthMm": 148, "heightMm": 210, "orientation": "portrait", "preprinted": true, "margins": map[string]any{"top": 8, "right": 8, "bottom": 8, "left": 8}, "fields": []Field{{ID: "medicines", Key: "medicines", X: 15, Y: 50, Width: 118, Height: 140, Font: "Amiri", FontSize: 12, Alignment: "left", Visible: true}}}
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Preprinted Rx", "body": layout}))
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('preprinted-rx','patient','prescription','{"medicines":[{"name":"Test medicine","amount":2,"unit":"ml","schedule":"Entered frequency","instructions":"Entered instruction"}]}','saved','staff',?,'staff',?)`, core.Now(), core.Now())
	artifact := dataID(t, h.call("staff", "POST", "records/preprinted-rx/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 || bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte("/Subtype /Image")) {
		t.Fatal(pdf.Code)
	}
	if !strings.Contains(medicineText([]any{map[string]any{"name": "Test", "instructions": "Entered instruction"}}), "Entered instruction") {
		t.Fatal("dose instruction missing")
	}
}

func TestPrescriptionPreviewRequiresPublishedCanonicalLayout(t *testing.T) {
	h := fixture(t)
	layout := DefaultLayout()
	layout.Preprinted = true
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Reference", "body": layout}))
	call := func(permissions []string, body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", "/api/v1/staff/print-templates/"+id+"/preview", bytes.NewReader(raw))
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: permissions}))
		w := httptest.NewRecorder()
		h.m.ServeHTTP(w, r)
		return w
	}
	payload := map[string]any{"body": map[string]any{"widthMm": 1}, "values": map[string]string{"medicines": "Entered medicine"}, "format": "svg"}
	if w := call([]string{"clinical.read"}, payload); w.Code != 403 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := call([]string{"records.print"}, payload); w.Code != 409 {
		t.Fatal(w.Code, w.Body.String())
	}
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Isolated fixture only"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	if w := call([]string{"records.print"}, payload); w.Code != 200 || !strings.Contains(w.Body.String(), `fill="none"`) {
		t.Fatal(w.Code, w.Body.String())
	}
	payload["values"] = map[string]string{"medicines": strings.Repeat("Long overflowing medicine ", 5000)}
	if w := call([]string{"records.print"}, payload); w.Code != 422 {
		t.Fatal("overflow accepted", w.Code)
	}
	missing := layout
	missing.Fields = nil
	if w := h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": missing, "values": map[string]string{"medicines": "Must not be omitted"}}); w.Code != 422 {
		t.Fatal("missing field accepted", w.Code)
	}
	layout.ReferenceAssetID = "00000000-0000-0000-0000-000000000001"
	if w := h.call("staff", "POST", "print-templates", map[string]any{"name": "Missing reference", "body": layout}); w.Code != 400 {
		t.Fatal("missing paper accepted", w.Code)
	}
}

func TestPrescriptionPaperRejectsUnsupportedFileAndUploadPermission(t *testing.T) {
	h := fixture(t)
	for _, permissions := range [][]string{{"printing.manage"}, {"records.print"}} {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		part, _ := writer.CreateFormFile("file", "paper.png")
		part.Write([]byte("not an image"))
		writer.Close()
		r := httptest.NewRequest("POST", "/api/v1/staff/print-paper-assets", &body)
		r.Header.Set("Content-Type", writer.FormDataContentType())
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: permissions}))
		w := httptest.NewRecorder()
		h.m.ServeHTTP(w, r)
		expected := 400
		if permissions[0] == "records.print" {
			expected = 403
		}
		if w.Code != expected {
			t.Fatal(w.Code, w.Body.String())
		}
	}
}
