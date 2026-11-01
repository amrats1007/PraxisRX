package clinic

import "testing"

func TestVaccinationSaveReturnsRecordingUserName(t *testing.T) {
	h := scheduledConfirmation(t)
	if _, err := h.db.Exec(`UPDATE users SET name='مسجّل التطعيم',name_en='Vaccination recorder' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "POST", "vaccination-encounters", confirmationBody("Brand", "LOT"), "creator-name")
	if code != 200 {
		t.Fatal(code, out)
	}
	record := out["data"].(map[string]any)["history"].(map[string]any)
	if record["createdByName"] != "مسجّل التطعيم" || record["createdByNameEn"] != "Vaccination recorder" {
		t.Fatal("saved vaccination lost its recording user", record)
	}
}

func TestVaccinationReadsUseStoredCreatorAndKeepGuardianProjection(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`,
		`INSERT INTO users(id,portal,username,name,name_en,password_hash,active,created_at) VALUES('original-recorder','staff','recorder','المسجّل الأصلي','Original recorder','unused',0,'2026-10-01')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('dose','p','v','vaccination_administration','{}','saved','original-recorder','2026-10-06T09:00:00Z')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	for _, portal := range []string{"staff", "guardian"} {
		for _, path := range []string{"records?patientId=p&kind=vaccination_administration", "records/dose"} {
			code, out := h.call(portal, "GET", path, "", "")
			if code != 200 {
				t.Fatal(portal, path, code, out)
			}
			var record map[string]any
			if path == "records/dose" {
				record = out["data"].(map[string]any)
			} else {
				record = out["data"].([]any)[0].(map[string]any)
			}
			if portal == "staff" {
				if record["createdBy"] != "original-recorder" || record["createdByName"] != "المسجّل الأصلي" || record["createdByNameEn"] != "Original recorder" {
					t.Fatal("read attributed vaccination to the viewer instead of its recorder", path, record)
				}
			} else {
				for _, key := range []string{"createdBy", "createdByName", "createdByNameEn"} {
					if _, exists := record[key]; exists {
						t.Fatal("guardian record exposed staff metadata", path, key)
					}
				}
			}
		}
	}
}
