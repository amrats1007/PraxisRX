package clinic

import "testing"

func TestGuardianVisitsListBoundVisitsAndVisibleContents(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE visits SET chief_complaint='staff only' WHERE id='v'`)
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
	if _, leaked := visit["chiefComplaint"]; leaked {
		t.Fatal("staff-only visit fields leaked", visit)
	}

	if code, _ = h.call("guardian", "GET", "visits?patientId=other", "", ""); code != 404 {
		t.Fatal("unbound patient visits must stay hidden", code)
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
