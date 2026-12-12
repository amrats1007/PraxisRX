package documents

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"strings"
	"testing"
)

func TestPrintedRecordRetainsDateOfBirthEstimate(t *testing.T) {
	for _, estimated := range []bool{false, true} {
		t.Run(map[bool]string{false: "known", true: "estimated"}[estimated], func(t *testing.T) {
			h := fixture(t)
			if _, err := h.s.e.DB.Exec("UPDATE patients SET dob_estimated=? WHERE id='patient'", estimated); err != nil {
				t.Fatal(err)
			}
			template := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "DOB provenance", "body": DefaultLayout()}))
			h.call("staff", "POST", "print-templates/"+template+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic physical test affirmation"})
			h.call("staff", "POST", "print-templates/"+template+"/publish", map[string]any{"version": 2})
			stamp := "2026-10-06T09:00:00Z"
			if _, err := h.s.e.DB.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('dob-print','patient','prescription','{}','saved','staff',?,'staff',?)", stamp, stamp); err != nil {
				t.Fatal(err)
			}
			artifact := dataID(t, h.call("staff", "POST", "records/dob-print/print", map[string]any{"templateId": template, "version": 1}))
			pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
			expected := "2024-01-01"
			if estimated {
				expected += " (تقريبي / Approx.)"
			}
			if pdf.Code != 200 || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte("/ActualText <FEFF"+utf16hex(expected)+">")) {
				t.Fatalf("printed DOB provenance missing: %d %s", pdf.Code, expected)
			}
			if !estimated && bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("Approx."))) {
				t.Fatal("known DOB was relabelled as estimated")
			}
		})
	}
}
func TestTimelineExportRetainsDateOfBirthEstimate(t *testing.T) {
	h := fixture(t)
	stamp := "2026-10-06T09:00:00Z"
	for _, query := range []string{
		"UPDATE patients SET dob_estimated=1 WHERE id='patient'",
		"INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('dob-binding','guardian','patient','parent','staff','2026-10-06T09:00:00Z','checked')",
		"INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('dob-export','patient','prescription','{}','saved','staff','" + stamp + "','staff','" + stamp + "')",
	} {
		if _, err := h.s.e.DB.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	for _, portal := range []string{"staff", "guardian"} {
		for _, format := range []string{"docx", "xlsx"} {
			w := h.call(portal, "GET", "records/export?patientId=patient&from=2026-10-06&to=2026-10-06&format="+format, nil)
			if w.Code != 200 {
				t.Fatalf("%s %s export: %d %s", portal, format, w.Code, w.Body.String())
			}
			archive, err := zip.NewReader(bytes.NewReader(w.Body.Bytes()), int64(w.Body.Len()))
			if err != nil {
				t.Fatal(err)
			}
			var content strings.Builder
			for _, file := range archive.File {
				if !strings.HasSuffix(file.Name, ".xml") {
					continue
				}
				r, err := file.Open()
				if err != nil {
					t.Fatal(err)
				}
				data, err := io.ReadAll(r)
				r.Close()
				if err != nil {
					t.Fatal(err)
				}
				decoder := xml.NewDecoder(bytes.NewReader(data))
				for {
					token, err := decoder.Token()
					if err == io.EOF {
						break
					}
					if err != nil {
						t.Fatal(err)
					}
					if text, ok := token.(xml.CharData); ok {
						content.Write(text)
					}
				}
			}
			if !strings.Contains(content.String(), "2024-01-01 (تقريبي / Approx.)") {
				t.Fatalf("%s %s exported estimated DOB as exact", portal, format)
			}
		}
	}
}
