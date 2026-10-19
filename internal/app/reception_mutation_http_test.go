package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
	"time"
)

func TestReceptionMutationHTTPProjectsCachedReplayAfterPermissionReduction(t *testing.T) {
	a := testApp(t)
	a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
	worker := fileActor(t, a, "reception-worker", "staff", []string{"queue.manage", "visits.intake"})
	execFixture(t, a, `INSERT INTO patients(id,name,dob,created_at) VALUES('child','Child','2024-01-01','2026-10-06T08:00:00Z')`)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,observations,observation_history,chief_complaint,created_at) VALUES('visit','child','consult','normal','2026-10-06T10:00:00Z','2026-10-06T08:00:00Z',1,'["chiefComplaint"]','{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}','[{"chiefComplaint":"private old complaint"}]','private current complaint','2026-10-06T08:00:00Z')`)
	body := `{"version":1,"queueOrder":1,"reason":"review same position"}`
	response := fileJSON(t, a, worker, "POST", "/api/v1/staff/visits/visit/queue", "review", body)
	fileStatus(t, response, 200)
	if fileData(t, response)["chiefComplaint"] != "private current complaint" {
		t.Fatal("authorized intake detail missing", response.Body.String())
	}
	var savedBefore string
	if err := a.Engine.DB.QueryRow(`SELECT response FROM commands WHERE actor_id='reception-worker' AND command_key='review'`).Scan(&savedBefore); err != nil {
		t.Fatal(err)
	}
	execFixture(t, a, `UPDATE users SET permissions='["queue.manage"]' WHERE id='reception-worker'`)
	response = fileJSON(t, a, worker, "POST", "/api/v1/staff/visits/visit/queue", "review", body)
	fileStatus(t, response, 200)
	data := fileData(t, response)
	for _, field := range []string{"chiefComplaint", "observations", "observationHistory", "requirements"} {
		if _, ok := data[field]; ok {
			t.Fatal("cached protected field leaked after real auth refresh", field, data)
		}
	}
	if data["id"] != "visit" || data["version"] != float64(2) {
		t.Fatal("confirmed operational replay lost", data)
	}
	if strings.Contains(response.Body.String(), "private") {
		t.Fatal(response.Body.String())
	}
	var savedAfter string
	if err := a.Engine.DB.QueryRow(`SELECT response FROM commands WHERE actor_id='reception-worker' AND command_key='review'`).Scan(&savedAfter); err != nil || savedBefore != savedAfter || !strings.Contains(savedAfter, "private current complaint") {
		t.Fatal("saved cache mutated", savedAfter, err)
	}
	response = fileJSON(t, a, worker, "GET", "/api/v1/staff/reception/day", "", "")
	fileStatus(t, response, 200)
	rows := fileData(t, response)["rows"].([]any)
	if len(rows) != 1 {
		t.Fatal(rows)
	}
	row := rows[0].(map[string]any)
	response = fileJSON(t, a, worker, "POST", "/api/v1/staff/visits/"+row["visitId"].(string)+"/queue", "fresh-review", core.JSON(map[string]any{"version": row["version"], "queueOrder": row["queueOrder"], "reason": "review from operational day"}))
	fileStatus(t, response, 200)
	for _, field := range []string{"chiefComplaint", "observations", "observationHistory", "requirements"} {
		if _, ok := fileData(t, response)[field]; ok {
			t.Fatal("new queue-only mutation leaked", field, response.Body.String())
		}
	}
}
func TestReceptionArrivalHTTPIntakePermissionBoundary(t *testing.T) {
	for _, tc := range []struct {
		name        string
		permissions []string
		want        int
	}{
		{"queue only", []string{"queue.manage", "visits.create"}, 403},
		{"legacy only", []string{"visits.manage", "visits.create"}, 403},
		{"intake", []string{"queue.manage", "visits.create", "visits.intake.create"}, 200},
		{"clinical creator", []string{"queue.manage", "visits.create", "clinical.create"}, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := testApp(t)
			a.Engine.Now = func() time.Time { return time.Date(2026, 10, 6, 9, 0, 0, 0, time.UTC) }
			worker := fileActor(t, a, "arrival-worker", "staff", tc.permissions)
			execFixture(t, a, `INSERT INTO patients(id,name,dob,created_at) VALUES('child','Child','2024-01-01','2026-10-06T08:00:00Z')`)
			execFixture(t, a, `INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"opens":"09:00","closes":"20:00","days":[0,1,2,3,4,5,6],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"urgentDurationMinutes":30,"priceMinor":10000,"urgentPriceMinor":12000,"enabled":true}]}','2026-10-06T08:00:00Z'),('vitals','{"fields":[{"key":"weight","unit":"kg","required":true}]}','2026-10-06T08:00:00Z')`)
			execFixture(t, a, `INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('appointment','child','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone',10000,'arrival-worker','2026-10-06T08:00:00Z')`)
			body := `{"patientId":"child","appointmentId":"appointment","chiefComplaint":"private complaint","observations":{"weight":{"value":12,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}}`
			response := fileJSON(t, a, worker, "POST", "/api/v1/staff/visits", "intake-arrival", body)
			fileStatus(t, response, tc.want)
			if tc.want == 403 {
				for _, table := range []string{"visits", "charges", "visit_registration"} {
					var count int
					if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
						t.Fatal("denied intake wrote", table, count, err)
					}
				}
				response = fileJSON(t, a, worker, "POST", "/api/v1/staff/visits", "deferred-arrival", `{"patientId":"child","appointmentId":"appointment"}`)
				fileStatus(t, response, 200)
			} else {
				var complaint string
				if err := a.Engine.DB.QueryRow(`SELECT chief_complaint FROM visits`).Scan(&complaint); err != nil || complaint != "private complaint" {
					t.Fatal(complaint, err)
				}
				execFixture(t, a, `UPDATE users SET permissions='["queue.manage","visits.create"]' WHERE id='arrival-worker'`)
				response = fileJSON(t, a, worker, "POST", "/api/v1/staff/visits", "intake-arrival", body)
				fileStatus(t, response, 403)
				var count int
				if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&count); err != nil || count != 1 {
					t.Fatal("revoked replay changed attendance", count, err)
				}
				return
			}
			for _, field := range []string{"chiefComplaint", "observations", "observationHistory", "requirements"} {
				if _, ok := fileData(t, response)[field]; ok {
					t.Fatal("projected arrival receipt leaked", field, response.Body.String())
				}
			}
		})
	}
}
