package documents

import (
	"archive/zip"
	"bytes"
	"encoding/json"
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
			if _, err := h.s.e.DB.Exec("INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('dob-print','patient','prescription','{}','signed','staff',?,'staff',?)", stamp, stamp); err != nil {
				t.Fatal(err)
			}
			artifact := dataID(t, h.call("staff", "POST", "records/dob-print/print", map[string]any{"templateId": template}))
			pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
			expected := "2024-01-01"
			if estimated {
				expected += " (تقريبي / Approx.)"
			}
			if pdf.Code != 200 || !bytes.Contains(pdf.Body.Bytes(), []byte("/ActualText <FEFF"+utf16hex(expected)+">")) {
				t.Fatalf("printed DOB provenance missing: %d %s", pdf.Code, expected)
			}
			if !estimated && bytes.Contains(pdf.Body.Bytes(), []byte(utf16hex("Approx."))) {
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
		"INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('dob-export','patient','prescription','{}','signed','staff','" + stamp + "','staff','" + stamp + "')",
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

func TestGrowthRetainsCanonicalAndSourceDateOfBirthEstimates(t *testing.T) {
	for _, rootEstimated := range []bool{false, true} {
		t.Run(map[bool]string{false: "estimated-source", true: "estimated-root"}[rootEstimated], func(t *testing.T) {
			h := fixture(t)
			if _, err := h.s.e.DB.Exec("UPDATE patients SET dob_estimated=? WHERE id='patient'", rootEstimated); err != nil {
				t.Fatal(err)
			}
			stamp := "2025-01-02T10:00:00Z"
			if _, err := h.s.e.DB.Exec("INSERT INTO patients(id,name,dob,dob_estimated,gender,canonical_id,created_at) VALUES('source','Source','2024-01-02',?,'male','patient',?)", !rootEstimated, stamp); err != nil {
				t.Fatal(err)
			}
			if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,created_at) VALUES('estimate-visit','source','examination','normal',?,?,1,'[]','{"weight":{"value":10,"unit":"kg"}}',?)`, stamp, stamp, stamp); err != nil {
				t.Fatal(err)
			}
			w := h.call("staff", "GET", "patients/patient/growth", nil)
			var out struct {
				Data map[string]any `json:"data"`
			}
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
				t.Fatalf("growth %d %s", w.Code, w.Body.String())
			}
			if out.Data["dobEstimated"] != rootEstimated {
				t.Fatalf("canonical DOB estimate lost: %v", out.Data)
			}
			points, _ := out.Data["points"].([]any)
			if len(points) == 0 {
				t.Fatal("source measurement missing")
			}
			for _, value := range points {
				point := value.(map[string]any)
				if point["sourceDobEstimated"] != !rootEstimated || point["sourceDob"] != "2024-01-02" || point["ageDays"] != float64(367) {
					t.Fatalf("source estimate or canonical chronological age changed: %v", point)
				}
			}
		})
	}
}
