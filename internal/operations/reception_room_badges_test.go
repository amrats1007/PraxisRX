package operations

import "testing"

func TestHomeRoomVisitTypeNamesIncludeDisabledTypes(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "occupied", "p", "in_room", "2026-10-06T08:00:00Z", 1)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('occupied-session','occupied','2026-10-06T08:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].enabled',json('false')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	day := receptionData(t, h, "?status=waiting&search=missing", "queue.read")
	code, dashboard := h.call("staff", "GET", "dashboard?view=workday", "", "")
	if code != 200 {
		t.Fatal(code, dashboard)
	}
	data := dashboard["data"].(map[string]any)
	for _, room := range []map[string]any{day["rooms"].([]any)[0].(map[string]any), data["rooms"].([]any)[0].(map[string]any)} {
		if room["visitType"] != "consult" || room["visitTypeNameAr"] != "كشف" || room["visitTypeNameEn"] != "Consult" {
			t.Fatal("home room needs the recorded visit type and its configured names even when disabled", room)
		}
	}
}

func TestReceptionRoomBadgesIncludeClinicalPatientAddress(t *testing.T) {
	for _, merged := range []bool{false, true} {
		t.Run(map[bool]string{false: "patient", true: "merged patient"}[merged], func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`UPDATE patients SET address='عنوان المريض المسجل',dob_estimated=1 WHERE id='p'`); err != nil {
				t.Fatal(err)
			}
			if merged {
				if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
					t.Fatal(err)
				}
				if _, err := h.db.Exec(`UPDATE patients SET address='عنوان مختلف للملف المرجعي' WHERE id='q'`); err != nil {
					t.Fatal(err)
				}
			}
			seedReceptionVisit(t, h, "occupied", "p", "in_room", "2026-10-06T08:00:00Z", 1)
			if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('occupied-session','occupied','2026-10-06T08:00:00Z','s')`); err != nil {
				t.Fatal(err)
			}
			code, clinical := h.call("staff", "GET", "visits?status=in_room", "", "")
			if code != 200 {
				t.Fatal(code, clinical)
			}
			visit := clinical["data"].([]any)[0].(map[string]any)
			day := receptionData(t, h, "?status=waiting&search=missing", "queue.read")
			for _, room := range []map[string]any{day["room"].(map[string]any), day["rooms"].([]any)[0].(map[string]any)} {
				if room["address"] != "عنوان المريض المسجل" || room["address"] != visit["patientAddress"] {
					t.Fatal("room address differs from the clinical visit", room, visit)
				}
				if room["dobEstimated"] != true {
					t.Fatal("estimated birth date lost", room)
				}
				if room["gender"] != visit["patientGender"] {
					t.Fatal("room gender differs from the clinical visit", room, visit)
				}
			}
			code, dashboard := h.call("staff", "GET", "dashboard?limit=1", "", "")
			if code != 200 {
				t.Fatal(code, dashboard)
			}
			data := dashboard["data"].(map[string]any)
			for _, room := range []map[string]any{data["rooms"].([]any)[0].(map[string]any), data["queue"].([]any)[0].(map[string]any)} {
				for _, key := range []string{"patientDob", "patientDobEstimated", "patientGender", "patientAddress"} {
					if room[key] != visit[key] {
						t.Fatalf("doctor home lost the visit patient's %s: room=%v visit=%v", key, room, visit)
					}
				}
			}
		})
	}
}
