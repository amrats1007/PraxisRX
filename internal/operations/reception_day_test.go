package operations

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func receptionGET(t *testing.T, h *harness, query string, permissions ...string) (int, map[string]any) {
	t.Helper()
	r := httptest.NewRequest("GET", "/api/v1/staff/reception/day"+query, nil)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: permissions}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}
func receptionData(t *testing.T, h *harness, query string, permissions ...string) map[string]any {
	t.Helper()
	code, out := receptionGET(t, h, query, permissions...)
	if code != 200 {
		t.Fatalf("day %d %v", code, out)
	}
	return out["data"].(map[string]any)
}
func booking(t *testing.T, h *harness, p, start, key string) string {
	t.Helper()
	return h.post("appointments", fmt.Sprintf(`{"patientId":%q,"startAt":%q,"visitType":"consult","priority":"normal","source":"phone"}`, p, start), key, 200)["data"].(map[string]any)["id"].(string)
}
func arrival(t *testing.T, h *harness, p, appointment, key string) map[string]any {
	t.Helper()
	return h.post("visits", fmt.Sprintf(`{"patientId":%q,"appointmentId":%q}`, p, appointment), key, 200)["data"].(map[string]any)
}
func noAttendance(t *testing.T, h *harness) {
	t.Helper()
	for _, table := range []string{"visits", "charges"} {
		var n int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
			t.Fatalf("%s count=%d err=%v", table, n, err)
		}
	}
}
func TestReceptionDayExpectedDoesNotCreateVisitOrCharge(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET phone='+201001112233' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	data := receptionData(t, h, "", "queue.read")
	rows := data["rows"].([]any)
	if len(rows) != 1 {
		t.Fatal(data)
	}
	row := rows[0].(map[string]any)
	if row["id"] != "appointment:"+id || row["kind"] != "expected" || row["canonicalPatientId"] != "p" || row["operatingDay"] != "2026-10-06" {
		t.Fatal(row)
	}
	if row["gender"] != "female" || row["phone"] != "+201001112233" {
		t.Fatal("patient badge data missing", row)
	}
	if _, ok := row["queueOrder"]; ok {
		t.Fatal(row)
	}
	if _, ok := row["readiness"]; ok {
		t.Fatal("fabricated readiness", row)
	}
	if data["counts"].(map[string]any)["expected"] != float64(1) || data["day"] != "2026-10-06" || data["nextDayAt"] != "2026-10-06T21:00:00Z" {
		t.Fatal(data)
	}
	noAttendance(t, h)
}
func TestReceptionDayArrivalReplacesExpectedRow(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	before := receptionData(t, h, "", "queue.read")["rows"].([]any)[0].(map[string]any)["id"]
	visit := arrival(t, h, "p", id, "arrive")
	data := receptionData(t, h, "", "queue.read")
	rows := data["rows"].([]any)
	if len(rows) != 1 {
		t.Fatal(data)
	}
	row := rows[0].(map[string]any)
	if row["id"] != before || row["kind"] != "visit" || row["visitId"] != visit["id"] || row["queueOrder"] != float64(1) {
		t.Fatal(row)
	}
	var day, source string
	if err := h.db.QueryRow(`SELECT operating_day,source FROM visit_registration WHERE visit_id=?`, visit["id"]).Scan(&day, &source); err != nil || day != "2026-10-06" || source != "phone" {
		t.Fatal(day, source, err)
	}
}
func seedReceptionVisit(t *testing.T, h *harness, id, p, status, at string, order int) {
	t.Helper()
	_, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,chief_complaint,created_at) VALUES(?,?,'consult','normal',?,?,?,?,'[]','private complaint',?)`, id, p, at, at, order, status, at)
	if err != nil {
		t.Fatal(err)
	}
}
func TestReceptionDayKeepsRoomOutsidePaginationAndMidnight(t *testing.T) {
	h := setup(t)
	allowOpenVisitBookings(t, h)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 13, 20, 59, 59, 999000000, time.UTC) }
	seedReceptionVisit(t, h, "old", "p", "waiting", "2026-10-12T12:00:00Z", 7)
	seedReceptionVisit(t, h, "room", "q", "in_room", "2026-10-13T12:00:00Z", 9)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room-session','room','2026-10-13T12:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	booking(t, h, "p", "2026-10-14T13:00:00+03:00", "tomorrow-p")
	booking(t, h, "q", "2026-10-14T14:00:00+03:00", "tomorrow-q")
	for _, offset := range []int{0, 1, 20} {
		data := receptionData(t, h, fmt.Sprintf("?limit=1&offset=%d&status=expected", offset), "queue.read")
		if data["room"].(map[string]any)["visitId"] != "room" {
			t.Fatal(data)
		}
		if len(data["rows"].([]any)) != 0 {
			t.Fatal("tomorrow leaked", data)
		}
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 13, 21, 0, 0, 0, time.UTC) }
	for _, offset := range []int{0, 1, 20} {
		data := receptionData(t, h, fmt.Sprintf("?limit=1&offset=%d&sort=name", offset), "queue.read")
		if data["day"] != "2026-10-14" || data["room"].(map[string]any)["visitId"] != "room" {
			t.Fatal(data)
		}
		counts := data["counts"].(map[string]any)
		if counts["expected"] != float64(2) || counts["waiting"] != float64(1) || counts["previous"] != float64(1) || counts["inRoom"] != float64(1) {
			t.Fatal(counts)
		}
		if data["hasMore"] != (offset < 3) {
			t.Fatal(data)
		}
	}
	data := receptionData(t, h, "?status=previous", "queue.read")
	rows := data["rows"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["operatingDay"] != "2026-10-12" {
		t.Fatal(data)
	}
	for _, id := range []string{"old", "room"} {
		var order, version int
		h.db.QueryRow(`SELECT queue_order,version FROM visits WHERE id=?`, id).Scan(&order, &version)
		if version != 1 || (id == "old" && order != 7) || (id == "room" && order != 9) {
			t.Fatal(id, order, version)
		}
	}
	data = receptionData(t, h, "?day=2026-10-13", "queue.read")
	if data["day"] != "2026-10-13" || len(data["rows"].([]any)) != 1 || data["room"].(map[string]any)["visitId"] != "room" {
		t.Fatal("selected day did not retain its visits and the current room", data)
	}
}

func TestReceptionDaySelectedDateKeepsVisitsCountsAndPermissionsInScope(t *testing.T) {
	h := setup(t)
	for index, row := range []struct{ id, status, at string }{
		{"older", "waiting", "2026-10-04T10:00:00Z"},
		{"selected-waiting", "waiting", "2026-10-05T10:00:00Z"},
		{"selected-completed", "post_consultation", "2026-10-05T11:00:00Z"},
		{"selected-cancelled", "cancelled", "2026-10-05T12:00:00Z"},
		{"current-room", "in_room", "2026-10-06T10:00:00Z"},
	} {
		seedReceptionVisit(t, h, row.id, "p", row.status, row.at, index+1)
	}
	if _, err := h.db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('selected-completed','2026-10-05','staff',''),('selected-cancelled','2026-10-05','staff',''); UPDATE visits SET arrived_at='2026-10-06T08:00:00Z' WHERE id='selected-completed'; UPDATE visits SET cancelled_at='2026-10-06T10:00:00Z' WHERE id='selected-cancelled'; INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('current-session','current-room','2026-10-06T10:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	data := receptionData(t, h, "?day=2026-10-05&attendedOnly=true", "queue.read")
	rows := data["rows"].([]any)
	if len(rows) != 3 || data["day"] != "2026-10-05" || data["nextDayAt"] != "2026-10-06T21:00:00Z" {
		t.Fatal(data)
	}
	for _, raw := range rows {
		if row := raw.(map[string]any); row["operatingDay"] != "2026-10-05" {
			t.Fatal("another day's visit leaked", row)
		}
	}
	counts := data["counts"].(map[string]any)
	if counts["waiting"] != float64(1) || counts["postConsultation"] != float64(1) || counts["cancelled"] != float64(1) || counts["inRoom"] != float64(0) || data["room"].(map[string]any)["visitId"] != "current-room" {
		t.Fatal(data)
	}
	page := receptionData(t, h, "?day=2026-10-05&attendedOnly=true&limit=1&offset=1", "queue.read")
	if len(page["rows"].([]any)) != 1 || page["counts"].(map[string]any)["waiting"] != float64(1) {
		t.Fatal(page)
	}
	if future := receptionData(t, h, "?day=2026-10-07&attendedOnly=true", "queue.read"); len(future["rows"].([]any)) != 0 {
		t.Fatal("current queue leaked into a future day", future)
	}
	if code, _ := receptionGET(t, h, "?day=2026-10-05"); code != 403 {
		t.Fatal("selected date bypassed read permissions", code)
	}
	var version, charges int
	if err := h.db.QueryRow("SELECT SUM(version) FROM visits").Scan(&version); err != nil || version != 5 {
		t.Fatal("date browsing changed visits", version, err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges); err != nil || charges != 0 {
		t.Fatal("date browsing created charges", charges, err)
	}
}
func TestReceptionDayHidesExpectedFromIntakeOnly(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	booking(t, h, "q", "2026-10-07T14:00:00+03:00", "future")
	if data := receptionData(t, h, "", "visits.intake"); len(data["rows"].([]any)) != 0 {
		t.Fatal(data)
	}
	arrival(t, h, "p", id, "arrive")
	data := receptionData(t, h, "", "visits.intake")
	if len(data["rows"].([]any)) != 1 {
		t.Fatal(data)
	}
	row := data["rows"].([]any)[0].(map[string]any)
	for _, key := range []string{"chiefComplaint", "observations", "priceMinor", "amountMinor", "requirements"} {
		if _, ok := row[key]; ok {
			t.Fatal(key, row)
		}
	}
	for _, query := range []string{"?preparation=complete"} {
		code, _ := receptionGET(t, h, query, "queue.read")
		if code != 403 {
			t.Fatal(query, code)
		}
	}
	for _, query := range []string{"?preparation=complete"} {
		code, _ := receptionGET(t, h, query, "*")
		if code != 200 {
			t.Fatal(query, code)
		}
	}
	code, _ := receptionGET(t, h, "", "appointments.manage")
	if code != 403 {
		t.Fatal(code)
	}
}

func TestReceptionDayPostConsultationCountUsesCurrentCohortBeforePaging(t *testing.T) {
	h := setup(t)
	for i, row := range []struct{ id, status, at string }{
		{"done-unsigned", "post_consultation", "2026-10-06T08:00:00Z"},
		{"done-signed", "post_consultation", "2026-10-06T08:10:00Z"},
		{"waiting", "waiting", "2026-10-06T08:20:00Z"},
		{"room", "in_room", "2026-10-06T08:30:00Z"},
		{"cancelled", "cancelled", "2026-10-06T08:40:00Z"},
		{"yesterday-done", "post_consultation", "2026-10-05T08:00:00Z"},
		{"yesterday-waiting", "waiting", "2026-10-05T08:10:00Z"},
	} {
		seedReceptionVisit(t, h, row.id, "p", row.status, row.at, i+1)
	}
	// Clinical finalization is independent from leaving the room: an unsigned
	// post-consultation visit counts; a finalized in-room visit does not.
	if _, err := h.db.Exec(`UPDATE visits SET clinical_finalized_at='2026-10-06T09:00:00Z' WHERE id IN ('done-signed','room')`); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('facet-room','room','2026-10-06T08:30:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	for _, offset := range []int{0, 1, 20} {
		for _, tc := range []struct {
			status string
			total  int
		}{{"", 5}, {"all", 5}, {"arrived", 5}, {"waiting", 2}, {"in_room", 1}, {"post_consultation", 2}, {"previous", 1}} {
			status := tc.status
			query := fmt.Sprintf("?attendedOnly=true&limit=1&offset=%d&status=%s", offset, status)
			data := receptionData(t, h, query, "queue.read")
			counts := data["counts"].(map[string]any)
			if counts["expected"] != float64(0) || counts["postConsultation"] != float64(2) || counts["waiting"] != float64(2) || counts["previous"] != float64(1) || counts["inRoom"] != float64(1) {
				t.Fatal("status selection changed facet counts", query, counts)
			}
			rows := data["rows"].([]any)
			wantRows := 0
			if offset < tc.total {
				wantRows = 1
			}
			if len(rows) != wantRows || data["hasMore"] != (offset+wantRows < tc.total) {
				t.Fatal("status selection did not scope pagination", query, data)
			}
			if len(rows) > 0 {
				row := rows[0].(map[string]any)
				if status == "previous" {
					if row["status"] != "waiting" || row["operatingDay"] != "2026-10-05" {
						t.Fatal("previous selection leaked other visits", query, row)
					}
				} else if status != "" && status != "all" && status != "arrived" && row["status"] != status {
					t.Fatal("status selection leaked other visits", query, row)
				}
			}
			if data["room"].(map[string]any)["visitId"] != "room" {
				t.Fatal("status selection changed occupied room", query, data)
			}
		}
	}
	data := receptionData(t, h, "?attendedOnly=true&status=waiting", "visits.intake")
	if data["counts"].(map[string]any)["postConsultation"] != float64(2) || len(data["rows"].([]any)) != 2 {
		t.Fatal("intake-only facet scope changed", data)
	}
}

func TestReceptionDayStatusFacetsRetainNonStatusFilters(t *testing.T) {
	h := setup(t)
	for i, row := range []struct{ id, patient, status, at, visitType, priority, source string }{
		{"matching-waiting", "p", "waiting", "2026-10-06T08:10:00Z", "consult", "urgent", "phone"},
		{"matching-room", "p", "in_room", "2026-10-06T08:20:00Z", "consult", "urgent", "phone"},
		{"matching-post", "p", "post_consultation", "2026-10-06T08:30:00Z", "consult", "urgent", "phone"},
		{"different-patient", "q", "in_room", "2026-10-06T08:10:00Z", "consult", "urgent", "phone"},
		{"different-time", "p", "in_room", "2026-10-06T09:10:00Z", "consult", "urgent", "phone"},
		{"different-type", "p", "in_room", "2026-10-06T08:10:00Z", "followup", "urgent", "phone"},
		{"different-priority", "p", "in_room", "2026-10-06T08:10:00Z", "consult", "normal", "phone"},
		{"different-source", "p", "in_room", "2026-10-06T08:10:00Z", "consult", "urgent", "walk-in"},
		{"future-waiting", "p", "waiting", "2026-10-07T08:10:00Z", "consult", "urgent", "phone"},
	} {
		seedReceptionVisit(t, h, row.id, row.patient, row.status, row.at, i+1)
		if _, err := h.db.Exec(`UPDATE visits SET visit_type=?,priority=? WHERE id=?`, row.visitType, row.priority, row.id); err != nil {
			t.Fatal(err)
		}
		if _, err := h.db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES(?,substr(?,1,10),?,'')`, row.id, row.at, row.source); err != nil {
			t.Fatal(err)
		}
	}
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	for _, patient := range []string{"p", "q"} {
		if err = identity.RefreshPatientSearch(context.Background(), tx, patient); err != nil {
			t.Fatal(err)
		}
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	for _, status := range []string{"waiting", "in_room", "post_consultation"} {
		query := "?attendedOnly=true&search=Child&visitType=consult&priority=urgent&source=phone&fromTime=11:00&toTime=11:59&status=" + status
		data := receptionData(t, h, query, "queue.read")
		counts := data["counts"].(map[string]any)
		if counts["expected"] != float64(0) || counts["waiting"] != float64(1) || counts["inRoom"] != float64(1) || counts["postConsultation"] != float64(1) || counts["previous"] != float64(0) {
			t.Fatal("facets ignored a non-status filter or Cairo cohort", query, counts)
		}
		rows := data["rows"].([]any)
		if len(rows) != 1 || rows[0].(map[string]any)["status"] != status || data["hasMore"] != false {
			t.Fatal("rows ignored selected status", query, data)
		}
	}
}

func TestReceptionDayStatusFacetsRetainPaymentChoiceAndPreparationFilters(t *testing.T) {
	h := setup(t)
	order := 0
	for _, status := range []string{"waiting", "in_room", "post_consultation"} {
		for _, variant := range []string{"matching", "unpaid", "unprepared"} {
			order++
			id := status + "-" + variant
			seedReceptionVisit(t, h, id, "p", status, "2026-10-06T08:00:00Z", order)
			amount := 0
			if variant == "unpaid" {
				amount = 10000
			}
			seedConsultation(t, h, id, amount, false)
			if variant != "unpaid" {
				seedReceptionMethod(t, h, id, "cash")
			}
			if variant == "unprepared" {
				if _, err := h.db.Exec(`UPDATE visits SET requirements='["chiefComplaint"]',chief_complaint='' WHERE id=?`, id); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	for _, tc := range []struct {
		filter string
		count  float64
	}{
		{"payment=paid", 2},
		{"preparation=complete", 2},
		{"payment=paid&preparation=complete", 1},
	} {
		for _, status := range []string{"waiting", "in_room", "post_consultation"} {
			for _, offset := range []int{0, 1, 20} {
				query := fmt.Sprintf("?attendedOnly=true&status=%s&limit=1&offset=%d&%s", status, offset, tc.filter)
				data := receptionData(t, h, query, "queue.read", "payments.record", "visits.intake")
				counts := data["counts"].(map[string]any)
				if counts["waiting"] != tc.count || counts["inRoom"] != tc.count || counts["postConsultation"] != tc.count || counts["expected"] != float64(0) {
					t.Fatal("facets ignored explicit readiness filters", query, counts)
				}
				rows := data["rows"].([]any)
				wantRows := 0
				if offset < int(tc.count) {
					wantRows = 1
				}
				if len(rows) != wantRows || data["hasMore"] != (offset+wantRows < int(tc.count)) {
					t.Fatal("readiness status page changed", query, data)
				}
				if len(rows) > 0 && rows[0].(map[string]any)["status"] != status {
					t.Fatal("readiness page leaked other statuses", query, rows)
				}
			}
		}
	}
	for _, permission := range []string{"queue.read", "visits.intake"} {
		code, out := receptionGET(t, h, "?status=waiting&payment=paid", permission)
		if code != 200 {
			t.Fatal("method filter required collection authority", code, out)
		}
	}
	data := receptionData(t, h, "?status=waiting&preparation=complete", "visits.intake")
	counts := data["counts"].(map[string]any)
	if counts["waiting"] != float64(2) || counts["inRoom"] != float64(2) || counts["postConsultation"] != float64(2) || counts["expected"] != float64(0) {
		t.Fatal("intake-only readiness facet scope changed", data)
	}
}
func TestReceptionDayFiltersNormalizedSearchAndValidation(t *testing.T) {
	h := setup(t)
	booking(t, h, "p", "2026-10-06T13:00:00+03:00", "p")
	booking(t, h, "q", "2026-10-06T14:00:00+03:00", "q")
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec(`UPDATE patients SET name='أحمد ١٢٣' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	if err = identity.RefreshPatientSearch(context.Background(), tx, "p"); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"?search=احمد%20123", "?source=phone&priority=normal&visitType=consult&fromTime=13:00&toTime=13:59"} {
		data := receptionData(t, h, query, "queue.read")
		if len(data["rows"].([]any)) != 1 || data["rows"].([]any)[0].(map[string]any)["patientId"] != "p" {
			t.Fatal(query, data)
		}
	}
	for _, query := range []string{"?search=%25", "?source=absent"} {
		if data := receptionData(t, h, query, "queue.read"); len(data["rows"].([]any)) != 0 {
			t.Fatal(data)
		}
	}
	for _, query := range []string{"?status=bad", "?sort=bad", "?priority=bad", "?visitType=bad", "?fromTime=25:00", "?toTime=2:00", "?limit=501", "?offset=-1", "?day=2026-02-30", "?day=2026-1-06", "?source=" + strings.Repeat("x", 101)} {
		code, _ := receptionGET(t, h, query, "queue.read")
		if code != 400 {
			t.Fatal(query, code)
		}
	}
}
func TestReceptionDayFractionalBoundaryAndSkippedMidnight(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 13, 21, 0, 0, 0, time.UTC) }
	for i, at := range []string{"2026-10-13T20:59:59.999Z", "2026-10-13T21:00:00Z", "2026-10-14T20:59:59.999Z", "2026-10-14T21:00:00Z"} {
		_, err := h.db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES(?,'p',?,?,'consult','normal','phone',10000,'s',?)`, fmt.Sprint(i), at, at, at)
		if err != nil {
			t.Fatal(err)
		}
	}
	data := receptionData(t, h, "", "queue.read")
	if len(data["rows"].([]any)) != 2 {
		t.Fatal(data)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 4, 23, 22, 0, 0, 0, time.UTC) }
	data = receptionData(t, h, "", "queue.read")
	if data["day"] != "2026-04-24" || data["nextDayAt"] != "2026-04-24T21:00:00Z" {
		t.Fatal(data)
	}
}
func TestDifferentPatientsStaffFutureAppointmentsMayOverlap(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 13, 9, 0, 0, 0, time.UTC) }
	booking(t, h, "p", "2026-10-13T13:00:00+03:00", "first")
	booking(t, h, "q", "2026-10-14T13:00:00+03:00", "second")
	patient := bookingPatient(t, h, "overlapping-future")
	code, out := h.call("staff", "POST", "appointments", fmt.Sprintf(`{"patientId":%q,"startAt":"2026-10-14T13:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, patient), "overlap")
	if code != 200 {
		t.Fatal(code, out)
	}
	noAttendance(t, h)
}
func TestStaffArrivalFutureDayWaitsForItsWorkday(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 13, 9, 0, 0, 0, time.UTC) }
	id := booking(t, h, "p", "2026-10-14T13:00:00+03:00", "book")
	code, out := h.call("staff", "POST", "visits", fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id), "arrive")
	if code != 409 || out["error"].(map[string]any)["code"] != "attendance_day_mismatch" {
		t.Fatal(code, out)
	}
	noAttendance(t, h)
	var arrived any
	h.db.QueryRow(`SELECT arrived_at FROM appointments WHERE id=?`, id).Scan(&arrived)
	if arrived != nil {
		t.Fatal(arrived)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 14, 9, 0, 0, 0, time.UTC) }
	arrival(t, h, "p", id, "arrive-on-booking-day")
}
func TestConcurrentAttendanceOneVisitNoCharge(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE patients SET phone='+201009998877' WHERE id='q'`); err != nil {
		t.Fatal(err)
	}
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf(`{"patientId":"q","appointmentId":%q}`, id)
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "visits", body, fmt.Sprint("arrive", i))
			statuses <- code
		}(i)
	}
	wg.Wait()
	close(statuses)
	wins, conflicts := 0, 0
	for code := range statuses {
		if code == 200 {
			wins++
		}
		if code == 409 {
			conflicts++
		}
	}
	if wins != 1 || conflicts != 1 {
		t.Fatal(wins, conflicts)
	}
	for table, want := range map[string]int{"appointments": 1, "visits": 1, "charges": 0} {
		var n int
		var patient string
		h.db.QueryRow("SELECT COUNT(*),patient_id FROM "+table).Scan(&n, &patient)
		if n != want || (want > 0 && patient != "p") {
			t.Fatal(table, n, patient)
		}
	}
	data := receptionData(t, h, "", "queue.read")
	row := data["rows"].([]any)[0].(map[string]any)
	if row["id"] != "appointment:"+id || row["canonicalPatientId"] != "q" || row["patientId"] != "p" {
		t.Fatal(data)
	}
	if row["gender"] != "male" || row["phone"] != "+201009998877" {
		t.Fatal("patient badges must use the current canonical patient", row)
	}
}
func TestArrivalCanonicalFamilyDedup(t *testing.T) {
	for _, status := range []string{"waiting", "in_room"} {
		t.Run(status, func(t *testing.T) {
			h := setup(t)
			id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
			h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`)
			seedReceptionVisit(t, h, "other", "q", status, "2026-10-06T08:00:00Z", 1)
			code, out := h.call("staff", "POST", "visits", fmt.Sprintf(`{"patientId":"q","appointmentId":%q}`, id), "arrive")
			if code != 409 || out["error"].(map[string]any)["code"] != "patient_already_arrived" {
				t.Fatal(code, out)
			}
		})
	}
}

// A direct registration for a patient already waiting or in the room is not an
// appointment edit, so it must not reuse the appointment-change wording.
func TestDirectRegistrationActiveVisitMessage(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "other", "p", "in_room", "2026-10-06T08:00:00Z", 1)
	for lang, want := range map[string]string{
		"ar": "للمريض زيارة أخرى مفتوحة في الانتظار أو داخل غرفة الفحص؛ راجعها في قائمة الانتظار أولاً",
		"en": "This patient already has another open visit waiting or in the exam room; review it in the waiting list first",
	} {
		r := httptest.NewRequest("POST", "/api/v1/staff/visits", strings.NewReader(`{"patientId":"p","visitType":"consult","priority":"normal"}`))
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}))
		r.Header.Set("Idempotency-Key", "active-visit-"+lang)
		r.Header.Set("Accept-Language", lang)
		w := httptest.NewRecorder()
		h.mux.ServeHTTP(w, r)
		var out struct {
			Error struct{ Code, Message string }
		}
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		if w.Code != 409 || out.Error.Code != "patient_already_arrived" || out.Error.Message != want {
			t.Fatal(lang, w.Code, w.Body.String())
		}
	}
}
func TestArrivalLateAndNoShowRespectWorkdayWithoutReason(t *testing.T) {
	for _, tc := range []struct {
		name, at, operatingDay string
		noShow                 bool
	}{
		{"after scheduled end", "2026-10-06T10:35:00Z", "2026-10-06", false},
		{"historical appointment", "2026-10-07T09:00:00Z", "2026-10-07", false},
		{"recorded no-show", "2026-10-06T10:35:00Z", "2026-10-06", true},
		{"historical no-show", "2026-10-07T09:00:00Z", "2026-10-07", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
			at, err := time.Parse(time.RFC3339, tc.at)
			if err != nil {
				t.Fatal(err)
			}
			h.e.Now = func() time.Time { return at }
			version := 1
			originalStatus, expectedStatus := "scheduled", "arrived"
			if tc.noShow {
				// A historical no-show was recorded on its original booking day;
				// prior-day appointment records themselves are now read-only.
				h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 35, 0, 0, time.UTC) }
				h.post("appointments/"+id+"/no-show", `{"version":1}`, "no-show", 200)
				h.e.Now = func() time.Time { return at }
				version = 2
				originalStatus, expectedStatus = "no_show", "no_show"
			}
			if _, err := h.db.Exec(`UPDATE appointments SET notes='Original booking note' WHERE id=?`, id); err != nil {
				t.Fatal(err)
			}
			body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":%d}`, id, version)
			if tc.operatingDay != "2026-10-06" {
				expectCapacityResponse(t, h, "staff", "visits", body, "arrive", 409, "attendance_day_mismatch")
				noAttendance(t, h)
				return
			}
			first := h.post("visits", body, "arrive", 200)["data"].(map[string]any)
			second := h.post("visits", body, "arrive", 200)["data"].(map[string]any)
			if first["id"] != second["id"] || first["patientId"] != "p" || first["appointmentId"] != id || first["queueOrder"] != float64(1) {
				t.Fatal(first, second)
			}
			for table, want := range map[string]int{"visits": 1, "charges": 0} {
				var count int
				if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != want {
					t.Fatal(table, count, err)
				}
			}
			var status, arrived, notes string
			var actualVersion int
			if err := h.db.QueryRow(`SELECT status,arrived_at,notes,version FROM appointments WHERE id=?`, id).Scan(&status, &arrived, &notes, &actualVersion); err != nil || status != expectedStatus || arrived != tc.at || actualVersion != version+1 {
				t.Fatal(status, arrived, actualVersion, err)
			}
			if notes != "Original booking note\nLate attendance; original status="+originalStatus {
				t.Fatal(notes)
			}
			data := receptionData(t, h, "", "queue.read")
			if len(data["rows"].([]any)) != 1 || data["rows"].([]any)[0].(map[string]any)["operatingDay"] != tc.operatingDay {
				t.Fatal(data)
			}
			expectCapacityResponse(t, h, "staff", "visits", body, "another-arrival", 409, "patient_already_arrived")
		})
	}
}

func TestLateArrivalStillChecksAppointmentSnapshotAndIdentity(t *testing.T) {
	for _, tc := range []struct {
		name, fields, status, code string
	}{
		{"other patient", `"patientId":"q"`, "scheduled", "appointment_unavailable"},
		{"stale appointment", `"patientId":"p","appointmentVersion":2`, "scheduled", "conflict"},
		{"different visit type", `"patientId":"p","visitType":"followup"`, "scheduled", "appointment_mismatch"},
		{"cancelled appointment", `"patientId":"p"`, "cancelled", "appointment_unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
			h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
			if tc.status != "scheduled" {
				if _, err := h.db.Exec(`UPDATE appointments SET status=? WHERE id=?`, tc.status, id); err != nil {
					t.Fatal(err)
				}
			}
			body := fmt.Sprintf(`{%s,"appointmentId":%q}`, tc.fields, id)
			code, out := h.call("staff", "POST", "visits", body, "arrive")
			want := 409
			if tc.code == "appointment_mismatch" {
				want = 400
			}
			if code != want || out["error"].(map[string]any)["code"] != tc.code {
				t.Fatal(code, out)
			}
			noAttendance(t, h)
		})
	}
}

func TestArrivalLegacyLateReasonStillReplaysExactly(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 35, 0, 0, time.UTC) }
	body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"lateArrivalReason":"previous client entry"}`, id)
	first := h.post("visits", body, "legacy-arrive", 200)["data"].(map[string]any)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	second := h.post("visits", body, "legacy-arrive", 200)["data"].(map[string]any)
	if first["id"] != second["id"] {
		t.Fatal(first, second)
	}
	var notes string
	if err := h.db.QueryRow(`SELECT notes FROM appointments WHERE id=?`, id).Scan(&notes); err != nil || notes != "\nLate attendance: previous client entry; original status=scheduled" {
		t.Fatal(notes, err)
	}
}

func TestReceptionDayQueueManageAndReplayRecheckStoredAuthority(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage","visits.create"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q}`, id)
	r := httptest.NewRequest("POST", "/api/v1/staff/visits", strings.NewReader(body))
	r.Header.Set("Idempotency-Key", "arrive")
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.manage", "visits.create"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	visit := out["data"].(map[string]any)
	// Required intake and single-room behavior remains in force for queue managers.
	settleConsultation(t, h, visit["id"].(string))
	_, err := New(h.e).RoomEntry(context.Background(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.manage"}}, "entry", visit["id"].(string), 1)
	if e, ok := err.(*core.Error); !ok || e.Code != "intake_incomplete" {
		t.Fatal(err)
	}
	if _, err = h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	code, _ := h.call("staff", "POST", "visits", body, "arrive")
	if code != 403 {
		t.Fatal("replay survived permission revocation", code)
	}
	code, _ = h.call("staff", "POST", "visits/"+visit["id"].(string)+"/queue", `{"version":1,"queueOrder":1,"reason":"move"}`, "move")
	if code != 403 {
		t.Fatal("stale actor reordered", code)
	}
}
func TestArrivalMergedSourceReplayRetainsOriginalAnchors(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	h.db.Exec(`UPDATE patients SET canonical_id='q' WHERE id='p'`)
	first := arrival(t, h, "q", id, "arrive")
	second := arrival(t, h, "q", id, "arrive")
	if first["id"] != second["id"] || first["patientId"] != "p" {
		t.Fatal(first, second)
	}
	for table, want := range map[string]int{"visits": 1, "charges": 0} {
		var n int
		h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n)
		if n != want {
			t.Fatal(table, n)
		}
	}
}
func TestArrivalAppointmentVersionPinsReviewedSnapshot(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	code, out := h.call("staff", "PUT", "appointments/"+id, updateBody(1, "2026-10-06T14:00:00+03:00"), "reschedule")
	if code != 200 {
		t.Fatal(code, out)
	}
	body := fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":1}`, id)
	code, out = h.call("staff", "POST", "visits", body, "reviewed-old")
	if code != 409 || out["error"].(map[string]any)["code"] != "conflict" {
		t.Fatal("stale reviewed snapshot accepted or wrong error", code, out)
	}
	noAttendance(t, h)
	body = fmt.Sprintf(`{"patientId":"p","appointmentId":%q,"appointmentVersion":2}`, id)
	code, out = h.call("staff", "POST", "visits", body, "reviewed-current")
	if code != 200 {
		t.Fatal(code, out)
	}
	visit := out["data"].(map[string]any)
	var version int
	if err := h.db.QueryRow(`SELECT version FROM appointments WHERE id=?`, id).Scan(&version); err != nil || version != 3 {
		t.Fatal(version, err)
	}
	code, out = h.call("staff", "POST", "visits", body, "reviewed-current")
	if code != 200 || out["data"].(map[string]any)["id"] != visit["id"] {
		t.Fatal("confirmed replay must survive appointment attendance increment", code, out)
	}
	for table, want := range map[string]int{"visits": 1, "charges": 0} {
		var n int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != want {
			t.Fatal(table, n, err)
		}
	}
}
