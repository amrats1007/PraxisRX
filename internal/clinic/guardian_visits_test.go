package clinic

import "testing"

func TestGuardianVisitsListBoundVisitsAndVisibleContents(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`
		INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at)
		VALUES('appointment','p','2026-10-06T08:00:00Z','2026-10-06T08:20:00Z','consult','normal','staff',1000,'arrived','s','2026-10-05T08:00:00Z');
		UPDATE visits SET appointment_id='appointment',chief_complaint='Cough',queue_order=7,observations='{"weight":{"value":12}}' WHERE id='v';
		INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('v','2026-10-06','walk-in','private visit notes');
		INSERT INTO visit_doctor_notes(visit_id,note) VALUES('v','private doctor note');
		INSERT INTO settings(key,value,updated_at) VALUES('registrationSources',
		'{"sources":[{"id":"walk-in","nameAr":"تسجيل مباشر","nameEn":"Direct Reception","enabled":true}],"defaultRegistration":"walk-in","defaultBooking":"walk-in"}','2026-10-06T08:00:00Z');
		INSERT INTO visit_registration_origins(visit_id,origin) VALUES('v','booking');
		INSERT INTO appointment_payment_choices(appointment_id,payment_mode) VALUES('appointment','later');
		INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES
		('second','v','2026-10-06T08:15:00Z','s','2026-10-06T08:20:00Z',NULL),
		('first','v','2026-10-06T08:01:00Z','s','2026-10-06T08:10:00Z','s');
	`); err != nil {
		t.Fatal(err)
	}
	h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-06T08:00:00Z')`)
	h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('hidden','other','consultation','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',2,'{}','2026-10-06T08:00:00Z')`)
	note := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"saved"}}`, "note")
	h.savedRecord(note)
	order := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "order")
	h.expect("staff", "test-orders/"+order+"/result", `{"version":1,"result":{"value":3}}`, "result", 200)

	code, out := h.call("guardian", "GET", "visits", "", "")
	visits, _ := out["data"].([]any)
	if code != 200 || len(visits) != 1 {
		t.Fatal("guardian visits must list only bound patients", code, out)
	}
	visit := visits[0].(map[string]any)
	if visit["id"] != "v" || visit["patientName"] != "Child" || visit["testCount"] != float64(1) {
		t.Fatal(visit)
	}
	if kinds, _ := visit["recordKinds"].([]any); len(kinds) != 1 || kinds[0] != "note" {
		t.Fatal("visible record kinds", visit)
	}
	for key, want := range map[string]any{
		"chiefComplaint":     "Cough",
		"queueOrder":         float64(7),
		"source":             "walk-in",
		"sourceNameEn":       "Direct Reception",
		"registrationOrigin": "booking",
		"bookingCreatedAt":   "2026-10-05T08:00:00Z",
		"paymentMode":        "later",
	} {
		if visit[key] != want {
			t.Errorf("%s = %v, want %v", key, visit[key], want)
		}
	}
	for _, key := range []string{"notes", "doctorNote", "observations", "observationHistory"} {
		if _, leaked := visit[key]; leaked {
			t.Errorf("private visit field %s was returned", key)
		}
	}
	sessions, _ := visit["roomSessions"].([]any)
	if len(sessions) != 2 {
		t.Fatal("expected paired room sessions", sessions)
	}
	for i, want := range []string{"2026-10-06T08:10:00Z", "2026-10-06T08:20:00Z"} {
		session := sessions[i].(map[string]any)
		if session["exitedAt"] != want || len(session) != 2 {
			t.Errorf("room session %d = %v", i, session)
		}
	}

	if code, _ = h.call("guardian", "GET", "visits?patientId=other", "", ""); code != 404 {
		t.Fatal("unbound patient visits must stay hidden", code)
	}
	if code, out = h.call("guardian", "GET", "visits?patientId=p&id=hidden", "", ""); code != 200 || len(out["data"].([]any)) != 0 {
		t.Fatal("exact visit must belong to the selected patient", code, out)
	}
	if code, out = h.call("guardian", "GET", "visits?patientId=p&id=v", "", ""); code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}

	h.legacyPrivateRecord(note, "doctor restriction")
	_, out = h.call("guardian", "GET", "visits?patientId=p", "", "")
	if kinds, _ := out["data"].([]any)[0].(map[string]any)["recordKinds"].([]any); len(kinds) != 0 {
		t.Fatal("restricted record counted", out)
	}

	h.db.Exec(`UPDATE bindings SET revoked_at='2026-10-06T09:00:00Z' WHERE id='b'`)
	if _, out = h.call("guardian", "GET", "visits", "", ""); len(out["data"].([]any)) != 0 {
		t.Fatal("revoked binding still lists visits", out)
	}
}
