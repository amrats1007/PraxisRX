package documents

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestPatientFileArtifactPagesResolveStaffRootAndPreserveOriginalPatients(t *testing.T) {
	h := fixture(t)
	for _, q := range []string{`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Old identity','patient','2030-01-14T08:00:00Z')`, `INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('root-record','patient','prescription','{}','signed','staff','2030-01-14T08:00:00Z','staff','2030-01-14T08:00:00Z'),('alias-record','alias','prescription','{}','signed','staff','2030-01-14T08:00:00Z','staff','2030-01-14T08:00:00Z')`, `INSERT INTO print_templates(id,name,body,created_at) VALUES('template','Template','{}','2030-01-14T08:00:00Z')`, `INSERT INTO print_artifacts(id,patient_id,record_id,template_id,template_version,record_version,hash,blob_key,created_by,created_at) VALUES('a','patient','root-record','template',1,1,'hash-a','a','staff','2030-01-14T08:00:00Z'),('b','alias','alias-record','template',1,1,'hash-b','b','staff','2030-01-14T08:00:00Z')`, `INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding','guardian','patient','parent','staff','2030-01-14T08:00:00Z','in person')`} {
		if _, err := h.s.e.DB.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	decode := func(body []byte) []Artifact {
		var out struct {
			Data []Artifact `json:"data"`
		}
		if err := json.Unmarshal(body, &out); err != nil {
			t.Fatal(err)
		}
		return out.Data
	}
	first := h.call("staff", "GET", "print-artifacts?patientId=alias&limit=1", nil)
	if first.Code != 200 || len(decode(first.Body.Bytes())) != 1 || first.Header().Get("X-Has-More") != "true" {
		t.Fatal(first.Code, first.Body.String(), first.Header())
	}
	second := h.call("staff", "GET", "print-artifacts?patientId=alias&limit=1&offset=1", nil)
	rows := decode(second.Body.Bytes())
	if second.Code != 200 || len(rows) != 1 || rows[0].ID == decode(first.Body.Bytes())[0].ID || second.Header().Get("X-Has-More") != "false" {
		t.Fatal(second.Code, second.Body.String(), second.Header())
	}
	all := h.call("staff", "GET", "print-artifacts?patientId=alias&limit=25", nil)
	seen := map[string]bool{}
	for _, row := range decode(all.Body.Bytes()) {
		seen[row.PatientID] = true
	}
	if !seen["patient"] || !seen["alias"] {
		t.Fatal("source anchors", core.JSON(seen))
	}
	guardian := h.call("guardian", "GET", "print-artifacts?patientId=patient&limit=1", nil)
	rows = decode(guardian.Body.Bytes())
	if guardian.Code != 200 || len(rows) != 1 || rows[0].PatientID != "patient" || guardian.Header().Get("X-Has-More") != "false" {
		t.Fatal("guardian expansion", guardian.Code, guardian.Body.String())
	}
}
