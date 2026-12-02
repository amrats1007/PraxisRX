package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"time"
)

type Service struct{ E *core.Engine }

func New(e *core.Engine) *Service { return &Service{E: e} }
func (s *Service) stamp() string  { return core.Time(s.E.Now()) }

type queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func camel(s string) string {
	parts := strings.Split(s, "_")
	for i := 1; i < len(parts); i++ {
		if len(parts[i]) > 0 {
			parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
		}
	}
	return strings.Join(parts, "")
}
func rows(ctx context.Context, q queryer, statement string, args ...any) ([]map[string]any, error) {
	r, err := q.QueryContext(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	cols, err := r.Columns()
	if err != nil {
		return nil, err
	}
	out := []map[string]any{}
	for r.Next() {
		values := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range values {
			ptrs[i] = &values[i]
		}
		if err = r.Scan(ptrs...); err != nil {
			return nil, err
		}
		item := map[string]any{}
		for i, c := range cols {
			v := values[i]
			if b, ok := v.([]byte); ok {
				v = string(b)
			}
			if c == "body" || c == "result" || c == "channel_snapshot" || c == "guardian_result_attachments" {
				if str, ok := v.(string); ok && json.Valid([]byte(str)) {
					var x any
					json.Unmarshal([]byte(str), &x)
					v = x
				}
			}
			if c == "restricted" || c == "quarantined" || c == "low" || c == "expired" {
				if n, ok := v.(int64); ok {
					v = n != 0
				}
			}
			item[camel(c)] = v
		}
		out = append(out, item)
	}
	return out, r.Err()
}
func one(ctx context.Context, q queryer, statement string, args ...any) (map[string]any, error) {
	out, err := rows(ctx, q, statement, args...)
	if err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, core.E("not_found", 404)
	}
	return out[0], nil
}
func validObject(v json.RawMessage) bool {
	var x map[string]any
	return len(v) > 0 && json.Unmarshal(v, &x) == nil && x != nil
}
func required(v string) bool { return strings.TrimSpace(v) != "" }
func (s *Service) route(mux *http.ServeMux, mw core.Middleware, method, path, perm string, guardian bool, h http.HandlerFunc) {
	entry := core.PermissionEntry(perm)
	if method == http.MethodGet || method == http.MethodHead {
		entry = core.ReadPermissionEntry(perm)
	}
	mux.Handle(method+" /api/v1/"+path, mw(entry, func(w http.ResponseWriter, r *http.Request) {
		a := core.ActorFrom(r.Context())
		if a.ID == "" {
			core.Fail(w, r, core.E("unauthorized", 401))
			return
		}
		portal := "staff"
		if guardian {
			portal = "guardian"
		}
		if a.Portal != portal || (!guardian && !canAny(a, entry)) {
			core.Fail(w, r, core.E("forbidden", 403))
			return
		}
		h(w, r)
	}))
}
func canAny(a core.Actor, permissions string) bool {
	for _, p := range strings.Split(permissions, "|") {
		if a.Can(p) {
			return true
		}
	}
	return false
}
func binding(ctx context.Context, q queryer, a core.Actor, patient string) error {
	var n int
	err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1", a.ID, patient).Scan(&n)
	if err != nil {
		return err
	}
	if n == 0 {
		return core.E("not_found", 404)
	}
	return nil
}
func visitPatient(ctx context.Context, q queryer, patient, visit string) error {
	var id string
	err := q.QueryRowContext(ctx, "SELECT id FROM patients WHERE id=?", patient).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return core.E("not_found", 404)
	}
	if err != nil {
		return err
	}
	if visit != "" {
		err = q.QueryRowContext(ctx, "SELECT patient_id FROM visits WHERE id=?", visit).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) || id != patient {
			return core.E("invalid_visit", 400)
		}
		if err != nil {
			return err
		}
	}
	return nil
}
func nullable(v string) any {
	if v == "" {
		return nil
	}
	return v
}
func (s *Service) Register(mux *http.ServeMux, mw core.Middleware) {
	s.registerClinical(mux, mw)
	s.registerExternalResults(mux, mw)
	s.registerTypedClinical(mux, mw)
	s.registerFinance(mux, mw)
	s.registerReports(mux, mw)
}

const orderCols = "id,patient_id,visit_id,name,category,instructions,status,result,restricted,version,created_at"

var staffOrderCols = orderCols + "," + core.TestResultVisitColumn +
	",COALESCE((SELECT result FROM guardian_test_submissions WHERE test_order_id=test_orders.id),'') AS guardian_reported_result" +
	guardianResultFilesColumn +
	",COALESCE((SELECT " + core.VisitDateExpression("v") + " FROM visits v WHERE v.id=test_orders.visit_id AND v.patient_id=test_orders.patient_id),'') AS visit_date" +
	",COALESCE((SELECT COALESCE(NULLIF(v.arrived_at,''),NULLIF(v.slot_at,''),v.created_at) FROM visits v WHERE v.id=test_orders.visit_id AND v.patient_id=test_orders.patient_id),'') AS visit_time"

const recordCols = "id,patient_id,visit_id,kind,body,status,restricted,restriction_reason,source_id,version,created_by,created_at,(SELECT name FROM users WHERE users.id=records.created_by) AS created_by_name,(SELECT name_en FROM users WHERE users.id=records.created_by) AS created_by_name_en"
const externalRecordIntegrity = "EXISTS(SELECT 1 FROM records r WHERE r.id=records.id AND " + core.ExternalRecordIntegrity + ")"
const staffPatientFamily = "(WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT id FROM family)"

// A binding to a merge target never grants access to a different source identity.
// Every ancestor must remain unrestricted, regardless of later amendments.
const visibleRecord = "status='saved' AND restricted=0 AND NOT EXISTS(WITH RECURSIVE ancestors(id,source_id,restricted) AS (SELECT p.id,p.source_id,p.restricted FROM records p WHERE p.id=records.source_id UNION SELECT p.id,p.source_id,p.restricted FROM records p JOIN ancestors a ON p.id=a.source_id) SELECT 1 FROM ancestors WHERE restricted=1) AND (kind<>'test_result' OR EXISTS(SELECT 1 FROM test_orders t WHERE t.id=json_extract(records.body,'$.testOrderId') AND t.status='resulted' AND t.restricted=0 AND t.patient_id=records.patient_id))" + " AND " + "EXISTS(SELECT 1 FROM records r WHERE r.id=records.id AND " + core.ExternalGuardianRecord + ")"

func (s *Service) registerClinical(mux *http.ServeMux, mw core.Middleware) {
	for _, portal := range []string{"staff", "guardian"} {
		guardian := portal == "guardian"
		s.route(mux, mw, "GET", portal+"/records/{id}", "clinical.read", guardian, s.recordDetail)
		s.route(mux, mw, "GET", portal+"/test-orders/{id}", "clinical.read|clinical.write|results.capture", guardian, s.orderDetail)
		s.route(mux, mw, "GET", portal+"/records", "clinical.read", guardian, func(w http.ResponseWriter, r *http.Request) {
			patient := r.URL.Query().Get("patientId")
			a := core.ActorFrom(r.Context())
			where, args := "1=1", []any{}
			if guardian {
				if patient == "" {
					where = "patient_id IN (SELECT patient_id FROM bindings WHERE guardian_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')"
					args = append(args, a.ID)
				} else {
					if err := binding(r.Context(), s.E.DB, a, patient); err != nil {
						core.Fail(w, r, err)
						return
					}
					where = "patient_id=?"
					args = append(args, patient)
				}
				where += " AND " + visibleRecord
			} else if patient != "" {
				root, err := staffFamilyRoot(r.Context(), s.E.DB, patient)
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				where = "patient_id IN " + staffPatientFamily
				args = append(args, root)
			}
			if visit := r.URL.Query().Get("visitId"); visit != "" {
				where += " AND visit_id=?"
				args = append(args, visit)
			}
			if kind := r.URL.Query().Get("kind"); kind != "" {
				kinds := strings.Split(kind, ",")
				if len(kinds) > 8 {
					core.Fail(w, r, core.E("invalid_input", 400))
					return
				}
				where += " AND kind IN (" + strings.TrimSuffix(strings.Repeat("?,", len(kinds)), ",") + ")"
				for _, value := range kinds {
					args = append(args, strings.TrimSpace(value))
				}
			}
			if status := r.URL.Query().Get("status"); status != "" {
				where += " AND status=?"
				args = append(args, status)
			}
			// The retired product table supplies archived labels for saved legacy doses only.
			out, err := pageRows(w, r, s.E.DB, "SELECT "+recordCols+",CASE WHEN kind='vaccination' THEN json_extract(body,'$.vaccineName') END AS product_name FROM records WHERE "+where+" AND "+externalRecordIntegrity+" ORDER BY created_at DESC,id DESC", args...)
			if guardian {
				for _, x := range out {
					projectGuardianRecord(x)
				}
			}
			core.Handle(w, r, out, err)
		})
		s.route(mux, mw, "GET", portal+"/test-orders", "clinical.read|clinical.write|results.capture", guardian, func(w http.ResponseWriter, r *http.Request) {
			where, args := "1=1", []any{}
			p := r.URL.Query().Get("patientId")
			if guardian {
				a := core.ActorFrom(r.Context())
				if p != "" {
					if err := binding(r.Context(), s.E.DB, a, p); err != nil {
						core.Fail(w, r, err)
						return
					}
					where = "patient_id=?"
					args = append(args, p)
				} else {
					where = "patient_id IN (SELECT patient_id FROM bindings WHERE guardian_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')"
					args = append(args, a.ID)
				}
				if r.URL.Query().Get("requested") == "1" {
					where += " AND ((" + visibleOrder + ") OR (" + requestedOrder + "))"
				} else {
					where += " AND " + visibleOrder
				}
			} else if p != "" {
				root, err := staffFamilyRoot(r.Context(), s.E.DB, p)
				if err != nil {
					core.Fail(w, r, err)
					return
				}
				where = "patient_id IN " + staffPatientFamily
				args = append(args, root)
			}
			if visit := r.URL.Query().Get("visitId"); visit != "" {
				where += " AND visit_id=?"
				args = append(args, visit)
			}
			columns := orderCols
			if !guardian {
				columns = staffOrderCols
			} else if r.URL.Query().Get("requested") == "1" {
				columns += ",EXISTS(SELECT 1 FROM guardian_test_submissions WHERE test_order_id=test_orders.id) AS guardian_result_submitted"
				columns += ",(SELECT submitted_at FROM guardian_test_submissions WHERE test_order_id=test_orders.id AND guardian_id=? AND test_orders.status='ordered') AS guardian_result_revision"
				columns += ",(SELECT result FROM guardian_test_submissions WHERE test_order_id=test_orders.id AND guardian_id=? AND test_orders.status='ordered') AS guardian_reported_result"
				columns += ",CASE WHEN EXISTS(SELECT 1 FROM guardian_test_submissions WHERE test_order_id=test_orders.id AND guardian_id=? AND test_orders.status='ordered') THEN (" + guardianResultFilesSelect + ") ELSE '[]' END AS guardian_result_attachments"
				owner := core.ActorFrom(r.Context()).ID
				args = append([]any{owner, owner, owner}, args...)
			}
			out, err := pageRows(w, r, s.E.DB, "SELECT "+columns+" FROM test_orders WHERE "+where+" ORDER BY created_at DESC,id DESC", args...)
			if guardian {
				for _, x := range out {
					delete(x, "restricted")
				}
			}
			core.Handle(w, r, out, err)
		})
	}
	s.route(mux, mw, "GET", "guardian/visits", "visits.read", true, s.guardianVisits)
	s.route(mux, mw, "POST", "guardian/test-orders/{id}/submit-result", "", true, s.submitGuardianTestResult)
	s.route(mux, mw, "POST", "staff/records", "clinical.write", false, s.createRecord)
	s.route(mux, mw, "POST", "staff/visits/{id}/finish", "visits.finish", false, s.finish)
	s.route(mux, mw, "POST", "staff/test-orders", "clinical.write", false, s.createOrder)
	s.route(mux, mw, "POST", "staff/test-orders/{id}/update", "clinical.write", false, s.updateOrderMetadata)
	for _, action := range []string{"result", "cancel"} {
		action := action
		perm := "clinical.write"
		if action == "result" {
			perm = "clinical.write|results.capture"
		}
		s.route(mux, mw, "POST", "staff/test-orders/{id}/"+action, perm, false, func(w http.ResponseWriter, r *http.Request) { s.updateOrder(w, r, action) })
	}
}

type recordInput struct {
	PatientID string          `json:"patientId"`
	VisitID   string          `json:"visitId"`
	Kind      string          `json:"kind"`
	Body      json.RawMessage `json:"body"`
}

func (s *Service) insertRecord(ctx context.Context, tx *sql.Tx, a core.Actor, in recordInput, source string) (map[string]any, error) {
	if !required(in.PatientID) || !required(in.Kind) || len(in.Kind) > 80 || !validObject(in.Body) {
		return nil, core.E("invalid_input", 400)
	}
	if in.Kind == "vaccination_recommendation" || in.Kind == "vaccine_plan" {
		return nil, core.E("vaccination_recommendation_retired", 410)
	}
	if err := visitPatient(ctx, tx, in.PatientID, in.VisitID); err != nil {
		return nil, err
	}
	var normalizeErr error
	in.Body, normalizeErr = normalizeEncounter(ctx, tx, in.Kind, in.Body, source)
	if normalizeErr != nil {
		return nil, normalizeErr
	}
	if in.Kind == "vaccination_history" {
		if err := configuredVaccinationDate(in.Body, s.E.Now()); err != nil {
			return nil, err
		}
		var body map[string]any
		json.Unmarshal(in.Body, &body)
		if body["scheduleConfirmation"] == true {
			if err := checkScheduledVaccinationDuplicate(ctx, tx, in, source); err != nil {
				return nil, err
			}
		}
	}
	if in.Kind == "vaccination_administration" {
		in.Body, normalizeErr = s.visitVaccinationBody(ctx, tx, in, source)
		if normalizeErr != nil {
			return nil, normalizeErr
		}
	}
	if err := validateClinical(in.Kind, string(in.Body)); err != nil {
		return nil, err
	}
	if in.Kind == "followup" {
		if err := validateFollowupDate(in.Body, s.E.Now()); err != nil {
			return nil, err
		}
	}
	restricted := false
	if source != "" {
		if err := tx.QueryRowContext(ctx, "SELECT restricted FROM records WHERE id=? AND patient_id=? AND kind=?", source, in.PatientID, in.Kind).Scan(&restricted); err != nil {
			return nil, core.E("invalid_record_source", 409)
		}
	}
	if in.Kind == "test_result" {
		var body map[string]any
		if err := json.Unmarshal(in.Body, &body); err != nil {
			return nil, err
		}
		var orderRestricted bool
		if err := tx.QueryRowContext(ctx, "SELECT restricted FROM test_orders WHERE id=? AND patient_id=? AND COALESCE(visit_id,'')=?", textField(body, "testOrderId"), in.PatientID, in.VisitID).Scan(&orderRestricted); err != nil {
			return nil, core.E("invalid_record_source", 409)
		}
		restricted = restricted || orderRestricted
	}
	id := core.ID()
	_, err := tx.ExecContext(ctx, "INSERT INTO records(id,patient_id,visit_id,kind,body,status,restricted,source_id,created_by,created_at) VALUES(?,?,?,?,?,'saved',?,?,?,?)", id, in.PatientID, nullable(in.VisitID), in.Kind, string(in.Body), restricted, nullable(source), a.ID, s.stamp())
	if err != nil {
		return nil, err
	}
	if source != "" {
		if _, err := tx.ExecContext(ctx, "UPDATE records SET status='superseded',version=version+1 WHERE id=? AND patient_id=? AND kind=? AND COALESCE(visit_id,'')=? AND status='saved'", source, in.PatientID, in.Kind, in.VisitID); err != nil {
			return nil, err
		}
	}
	return one(ctx, tx, "SELECT "+recordCols+" FROM records WHERE id=?", id)
}
func (s *Service) createRecord(w http.ResponseWriter, r *http.Request) {
	var in recordInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.Kind == "external_test_result" || in.Kind == "test_result" || in.Kind == "vaccination" || in.Kind == "vaccination_administration" {
		core.Fail(w, r, core.E("use_dedicated_workflow", 400))
		return
	}
	s.command(w, r, "record.create", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		return s.insertRecord(r.Context(), tx, core.ActorFrom(r.Context()), in, "")
	})
}

type versionInput struct {
	Version int64 `json:"version"`
}

func (s *Service) finish(w http.ResponseWriter, r *http.Request) {
	var in versionInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	r = r.WithContext(staffCommandAuthority(r.Context(), "visits.finish", nil))
	s.command(w, r, "visit.finish", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "visits", id, in.Version); err != nil {
			return nil, err
		}
		var status, room string
		if err := tx.QueryRowContext(ctx, "SELECT status FROM visits WHERE id=?", id).Scan(&status); err != nil {
			return nil, err
		}
		if status != "in_room" {
			return nil, core.E("visit_not_in_room", 409)
		}
		if err := tx.QueryRowContext(ctx, "SELECT id FROM room_sessions WHERE visit_id=? AND exited_at IS NULL", id).Scan(&room); err != nil {
			return nil, core.E("not_in_room", 409)
		}
		if _, err := tx.ExecContext(ctx, "UPDATE room_sessions SET exited_at=?,exited_by=? WHERE id=? AND visit_id=? AND exited_at IS NULL", core.Time(s.E.CommandTime(tx)), core.ActorFrom(ctx).ID, room, id); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE visits SET status='post_consultation',version=version+1 WHERE id=? AND version=?", id, in.Version); err != nil {
			return nil, err
		}
		return one(ctx, tx, "SELECT id,status,version,"+core.VisitLifecycleFields("")+" FROM visits WHERE id=?", id)
	})
}
func (s *Service) createOrder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		PatientID    string `json:"patientId"`
		VisitID      string `json:"visitId"`
		Name         string `json:"name"`
		Category     string `json:"category"`
		Instructions string `json:"instructions"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "test.create", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Name) || !required(in.Category) {
			return nil, core.E("invalid_input", 400)
		}
		if err := visitPatient(r.Context(), tx, in.PatientID, in.VisitID); err != nil {
			return nil, err
		}
		id := core.ID()
		if _, err := tx.ExecContext(r.Context(), "INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,created_at) VALUES(?,?,?,?,?,?,?)", id, in.PatientID, nullable(in.VisitID), in.Name, in.Category, in.Instructions, s.stamp()); err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT "+orderCols+" FROM test_orders WHERE id=?", id)
	})
}
func (s *Service) updateOrder(w http.ResponseWriter, r *http.Request, action string) {
	var in struct {
		Version       int64           `json:"version"`
		Result        json.RawMessage `json:"result"`
		Reason        string          `json:"reason"`
		ResultVisitID string          `json:"resultVisitId,omitempty"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "test."+action, id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "test_orders", id, in.Version); err != nil {
			return nil, err
		}
		var status, patient, visit string
		if err := tx.QueryRowContext(ctx, "SELECT status,patient_id,COALESCE(visit_id,'') FROM test_orders WHERE id=?", id).Scan(&status, &patient, &visit); err != nil {
			return nil, err
		}
		switch action {
		case "result":
			if (status != "ordered" && status != "resulted") || !validObject(in.Result) {
				return nil, core.E("invalid_input", 400)
			}
			if !core.ResultHasContent(in.Result) {
				var files int
				if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM attachments WHERE test_order_id=? AND patient_id=? AND size>0`, id, patient).Scan(&files); err != nil {
					return nil, err
				}
				if files == 0 {
					return nil, core.E("result_content_required", 400)
				}
			}
			resultVisit, err := core.ResultCaptureVisit(ctx, tx, patient, id, in.ResultVisitID)
			if err != nil {
				return nil, err
			}
			source := ""
			err = tx.QueryRowContext(ctx, "SELECT id FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? ORDER BY COALESCE(json_extract(body,'$.orderVersion'),0) DESC,created_at DESC,id DESC LIMIT 1", id).Scan(&source)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, "UPDATE records SET status='superseded',version=version+1 WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? AND status='saved'", id); err != nil {
				return nil, err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE test_orders SET result=?,status='resulted',version=version+1 WHERE id=?", string(in.Result), id); err != nil {
				return nil, err
			}
			body := map[string]any{"testOrderId": id, "result": in.Result, "orderVersion": in.Version + 1, "revisionReason": in.Reason}
			if resultVisit != "" {
				body["resultVisitId"] = resultVisit
			}
			_, err = s.insertRecord(ctx, tx, core.ActorFrom(ctx), recordInput{patient, visit, "test_result", json.RawMessage(core.JSON(body))}, source)
			if err != nil {
				return nil, err
			}
		case "cancel":
			if status != "ordered" {
				return nil, core.E("conflict", 409)
			}
			note := ""
			if required(in.Reason) {
				note = "\nCancellation: " + in.Reason
			}
			if _, err := tx.ExecContext(ctx, "UPDATE test_orders SET status='cancelled',instructions=instructions||?,version=version+1 WHERE id=?", note, id); err != nil {
				return nil, err
			}
		}
		return one(ctx, tx, "SELECT "+staffOrderCols+" FROM test_orders WHERE id=?", id)
	})
}
func (s *Service) updateOrderMetadata(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version      int64  `json:"version"`
		Name         string `json:"name"`
		Category     string `json:"category"`
		Instructions string `json:"instructions"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "test.update", id, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Name) || !required(in.Category) {
			return nil, core.E("invalid_input", 400)
		}
		if err := core.Version(tx, r.Context(), "test_orders", id, in.Version); err != nil {
			return nil, err
		}
		var status string
		if err := tx.QueryRowContext(r.Context(), "SELECT status FROM test_orders WHERE id=?", id).Scan(&status); err != nil {
			return nil, err
		}
		if status != "ordered" {
			return nil, core.E("conflict", 409)
		}
		if _, err := tx.ExecContext(r.Context(), "UPDATE test_orders SET name=?,category=?,instructions=?,version=version+1 WHERE id=?", in.Name, in.Category, in.Instructions, id); err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT "+orderCols+" FROM test_orders WHERE id=?", id)
	})
}

// Parse UTC or offset times explicitly; comparisons use time values, never text order.
func parseTime(v string) (time.Time, error) {
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return time.Time{}, core.E("invalid_time", 400)
	}
	return t, nil
}
