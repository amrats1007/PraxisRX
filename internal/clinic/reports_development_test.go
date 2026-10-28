package clinic

import "testing"

func TestReportSpringForwardDayExcludesTheFollowingMidnight(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-04-24T20:30:00Z' WHERE id='v';
INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES
('next-day','p','consult','normal','','2026-04-24T21:30:00Z',2,'waiting','[]','2026-04-24T21:30:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-04-24&to=2026-04-24", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	data := response["data"].(map[string]any)
	days := data["visitsByDay"].([]any)
	if data["visits"] != float64(1) || len(days) != 1 || days[0].(map[string]any)["visits"] != float64(1) {
		t.Fatal("next Cairo day's first hour leaked into the report", data["visits"], days)
	}
}

func TestReportMalformedVisitTimestampReturnsAnErrorWithoutPanicking(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-10-06T08:xx:00Z' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if problem := recover(); problem != nil {
			t.Fatal("report crashed on a saved invalid timestamp", problem)
		}
	}()
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 409 {
		t.Fatal("invalid report data was not reported", code, response)
	}
}

func TestReportVisitTypesUseConfiguredBilingualLabels(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE visits SET visit_type='custom-type' WHERE id='v';INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"visitTypes":[{"id":"custom-type","nameAr":"متابعة خاصة","nameEn":"Special follow-up"}]}','now')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	types := response["data"].(map[string]any)["visitsByType"].([]any)
	if len(types) != 1 || types[0].(map[string]any)["labelAr"] != "متابعة خاصة" || types[0].(map[string]any)["labelEn"] != "Special follow-up" {
		t.Fatal("report displayed an opaque type identifier", types)
	}
}

func TestReportDailyVisitsRespectCairoAutumnClockChange(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-10-29T21:30:00Z',visit_type='consult' WHERE id='v';
INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES
('after-change','p','consult','normal','','2026-10-29T22:30:00Z',2,'waiting','[]','2026-10-29T22:30:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-10-29&to=2026-10-30", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	days := response["data"].(map[string]any)["visitsByDay"].([]any)
	if len(days) != 2 || days[0].(map[string]any)["visits"] != float64(1) || days[1].(map[string]any)["visits"] != float64(1) {
		t.Fatal("fixed-offset grouping changed a Cairo day", days)
	}
}

func TestReportDailyVisitsUseCairoDaysAndIncludeEmptyDates(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-10-05T21:00:00Z',visit_type='consult' WHERE id='v';
INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES
('second','p','consult','normal','','2026-10-06T21:05:00Z',2,'post_consultation','[]','2026-10-06T21:05:00Z'),
('outside','p','consult','normal','','2026-10-05T20:59:59Z',3,'waiting','[]','2026-10-05T20:59:59Z')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-08", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	data := response["data"].(map[string]any)
	days, ok := data["visitsByDay"].([]any)
	if !ok || len(days) != 3 {
		t.Fatal("daily series missing", data["visitsByDay"])
	}
	for i, expected := range []float64{1, 1, 0} {
		row := days[i].(map[string]any)
		if row["visits"] != expected {
			t.Fatal("wrong Cairo day", row)
		}
	}
	if days[0].(map[string]any)["date"] != "2026-10-06" || days[2].(map[string]any)["date"] != "2026-10-08" {
		t.Fatal(days)
	}
	if data["visits"] != float64(2) {
		t.Fatal("daily totals differ from period", data)
	}
	if len(data["visitsByStatus"].([]any)) != 2 || len(data["visitsByType"].([]any)) != 1 {
		t.Fatal("visit breakdowns missing", data)
	}
}

func TestReportWaitingSamplesUseOnlyTheFirstRoomEntry(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-10-06T08:00:00Z' WHERE id='v';
INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES
('first-entry','v','2026-10-06T08:10:00Z','s','2026-10-06T08:20:00Z','s'),
('second-entry','v','2026-10-06T08:30:00Z','s','2026-10-06T08:40:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	queue := response["data"].(map[string]any)["queue"].(map[string]any)
	if queue["enteredCount"] != float64(2) || queue["waitSampleCount"] != float64(1) || queue["averageWaitMinutes"] != float64(10) || queue["p95WaitMinutes"] != float64(10) || queue["roomMinutes"] != float64(20) {
		t.Fatal("re-entry distorted first wait", queue)
	}
	if _, err := h.db.Exec(`UPDATE visits SET arrived_at='2026-10-05T08:00:00Z' WHERE id='v';UPDATE room_sessions SET entered_at='2026-10-05T08:10:00Z',exited_at='2026-10-05T08:20:00Z' WHERE id='first-entry'`); err != nil {
		t.Fatal(err)
	}
	_, response = h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	queue = response["data"].(map[string]any)["queue"].(map[string]any)
	if queue["enteredCount"] != float64(1) || queue["waitSampleCount"] != float64(0) {
		t.Fatal("a repeat entry became a first-wait sample", queue)
	}
}

func TestReportDiagnosisIncludesCurrentSavedCatalogSnapshots(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES
('diagnosis-old','p','v','diagnosis','{"diagnosisId":"d","diagnosisType":"final","diagnosisNameAr":"تشخيص سابق","diagnosisNameEn":"Old diagnosis"}','superseded','s','2026-10-06T08:00:00Z');
INSERT INTO records(id,patient_id,visit_id,kind,body,status,source_id,created_by,created_at) VALUES
('diagnosis-current','p','v','diagnosis','{"diagnosisId":"d","diagnosisType":"final","diagnosisNameAr":"التهاب الشعب","diagnosisNameEn":"Bronchitis"}','saved','diagnosis-old','s','2026-10-06T09:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	rows := response["data"].(map[string]any)["diagnoses"].([]any)
	if len(rows) != 1 {
		t.Fatal("current diagnosis snapshot missing", rows)
	}
	row := rows[0].(map[string]any)
	if row["labelAr"] != "التهاب الشعب" || row["labelEn"] != "Bronchitis" || row["stage"] != "final" || row["count"] != float64(1) {
		t.Fatal(row)
	}
}

func TestReportVaccinationsUseLatestDetailsAndKeepOutsideRegistrationsSeparate(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES
('clinic-root','p','v','vaccination_administration','{"vaccineName":"Old vaccine","vaccineType":"Old brand","doseAmount":1,"doseUnit":"mg"}','superseded','s','2026-10-06T08:00:00Z'),
('legacy-vaccine','p','v','vaccination','{"vaccineName":"Legacy vaccine","quantity":2}','saved','s','2026-10-06T08:00:00Z'),
('outside-vaccine','p','v','vaccination_history','{"vaccineName":"Outside vaccine","administrationLocation":"outside"}','saved','s','2026-10-06T08:00:00Z'),
('cancelled-vaccine','p','v','vaccination_administration','{"vaccineName":"Cancelled vaccine"}','cancelled','s','2026-10-06T08:00:00Z');
INSERT INTO records(id,patient_id,visit_id,kind,body,status,source_id,created_by,created_at) VALUES
('clinic-current','p','v','vaccination_administration','{"vaccineName":"Corrected vaccine","vaccineType":"Current brand","doseAmount":0.5,"doseUnit":"ml"}','saved','clinic-root','s','2026-10-07T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	vaccines := response["data"].(map[string]any)["vaccinations"].(map[string]any)
	if vaccines["clinicAdministrations"] != float64(2) || vaccines["historyEntries"] != float64(1) || vaccines["outsideEntries"] != float64(1) {
		t.Fatal("wrong registration totals", vaccines)
	}
	rows := vaccines["byProduct"].([]any)
	if len(rows) != 2 {
		t.Fatal("current vaccination absent from breakdown", rows)
	}
	found := false
	for _, value := range rows {
		row := value.(map[string]any)
		if row["vaccineName"] == "Corrected vaccine" {
			found = row["vaccineType"] == "Current brand" && row["doseAmount"] == 0.5 && row["doseUnit"] == "ml" && row["administrations"] == float64(1) && row["units"] == nil
		}
	}
	if !found {
		t.Fatal("latest details or dose information lost", rows)
	}
}
