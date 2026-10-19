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
			if c == "body" || c == "result" || c == "channel_snapshot" {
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
	s.registerStock(mux, mw)
	s.registerFinance(mux, mw)
	s.registerChatReports(mux, mw)
}

const recordCols = "id,patient_id,visit_id,kind,body,status,restricted,restriction_reason,signed_by,signed_at,source_id,version,created_by,created_at"
const externalRecordIntegrity = "EXISTS(SELECT 1 FROM records r WHERE r.id=records.id AND " + core.ExternalRecordIntegrity + ")"
const staffPatientFamily = "(WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT id FROM family)"

// A binding to a merge target never grants access to a different source identity.
// Every ancestor must remain unrestricted, regardless of later amendments.
const visibleRecord = "status='signed' AND restricted=0 AND NOT EXISTS(WITH RECURSIVE ancestors(id,source_id,restricted) AS (SELECT p.id,p.source_id,p.restricted FROM records p WHERE p.id=records.source_id UNION SELECT p.id,p.source_id,p.restricted FROM records p JOIN ancestors a ON p.id=a.source_id) SELECT 1 FROM ancestors WHERE restricted=1) AND (kind<>'test_result' OR EXISTS(SELECT 1 FROM test_orders t WHERE t.id=json_extract(records.body,'$.testOrderId') AND t.status='reviewed' AND t.restricted=0 AND t.patient_id=records.patient_id))" + " AND " + "EXISTS(SELECT 1 FROM records r WHERE r.id=records.id AND " + core.ExternalGuardianRecord + ")"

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
			out, err := pageRows(w, r, s.E.DB, "SELECT "+recordCols+",(SELECT name FROM stock_products WHERE records.kind='vaccination' AND id=json_extract(records.body,'$.productId')) AS product_name FROM records WHERE "+where+" AND "+externalRecordIntegrity+" ORDER BY created_at DESC,id DESC", args...)
			if guardian {
				for _, x := range out {
					delete(x, "restricted")
					delete(x, "restrictionReason")
					delete(x, "createdBy")
					delete(x, "signedBy")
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
				where += " AND " + visibleOrder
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
			out, err := pageRows(w, r, s.E.DB, "SELECT * FROM test_orders WHERE "+where+" ORDER BY created_at DESC,id DESC", args...)
			if guardian {
				for _, x := range out {
					delete(x, "reviewedBy")
					delete(x, "restricted")
				}
			}
			core.Handle(w, r, out, err)
		})
	}
	s.route(mux, mw, "POST", "staff/records", "clinical.write", false, s.createRecord)
	s.route(mux, mw, "POST", "staff/records/{id}/sign", "clinical.sign", false, s.signRecord)
	s.route(mux, mw, "POST", "staff/records/{id}/restrict", "clinical.restrict", false, s.restrictRecord)
	s.route(mux, mw, "POST", "staff/records/{id}/amend", "clinical.write", false, s.amendRecord)
	s.route(mux, mw, "POST", "staff/visits/{id}/finalize", "clinical.sign", false, s.finalize)
	s.route(mux, mw, "POST", "staff/test-orders", "clinical.write", false, s.createOrder)
	s.route(mux, mw, "POST", "staff/test-orders/{id}/update", "clinical.write", false, s.updateOrderMetadata)
	for _, action := range []string{"result", "review", "cancel"} {
		action := action
		perm := "clinical.write"
		if action == "result" {
			perm = "clinical.write|results.capture"
		}
		if action == "review" {
			perm = "clinical.sign"
		}
		s.route(mux, mw, "POST", "staff/test-orders/{id}/"+action, perm, false, func(w http.ResponseWriter, r *http.Request) { s.updateOrder(w, r, action) })
	}
	s.route(mux, mw, "GET", "staff/tasks", "tasks.manage", false, s.listAssistantTasks)
	s.route(mux, mw, "GET", "staff/tasks/{id}", "tasks.manage", false, s.assistantTaskDetail)
	s.route(mux, mw, "GET", "staff/tasks/{id}/history", "tasks.manage", false, s.assistantTaskHistory)
	s.route(mux, mw, "POST", "staff/tasks/{id}/complete", "tasks.manage", false, s.completeTask)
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
	if err := visitPatient(ctx, tx, in.PatientID, in.VisitID); err != nil {
		return nil, err
	}
	var normalizeErr error
	in.Body, normalizeErr = normalizeEncounter(ctx, tx, in.Kind, in.Body, source)
	if normalizeErr != nil {
		return nil, normalizeErr
	}
	id := core.ID()
	_, err := tx.ExecContext(ctx, "INSERT INTO records(id,patient_id,visit_id,kind,body,source_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)", id, in.PatientID, nullable(in.VisitID), in.Kind, string(in.Body), nullable(source), a.ID, s.stamp())
	if err != nil {
		return nil, err
	}
	return one(ctx, tx, "SELECT "+recordCols+" FROM records WHERE id=?", id)
}
func (s *Service) createRecord(w http.ResponseWriter, r *http.Request) {
	var in recordInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.Kind == "external_test_result" || in.Kind == "test_result" || in.Kind == "vaccination" {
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

func (s *Service) signRecord(w http.ResponseWriter, r *http.Request) {
	var in versionInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "record.sign", id, in, func(tx *sql.Tx) (any, error) {
		if err := core.Version(tx, r.Context(), "records", id, in.Version); err != nil {
			return nil, err
		}
		var status, kind, body string
		if err := tx.QueryRowContext(r.Context(), "SELECT status,kind,body FROM records WHERE id=?", id).Scan(&status, &kind, &body); err != nil {
			return nil, err
		}
		if status != "draft" {
			return nil, core.E("conflict", 409)
		}
		if err := validateClinical(kind, body); err != nil {
			return nil, err
		}
		if kind == "external_test_result" {
			return nil, core.E("use_result_revision_workflow", 409)
		}
		if kind == "test_result" {
			var b map[string]any
			json.Unmarshal([]byte(body), &b)
			var reviewed int
			tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM test_orders WHERE id=? AND status='reviewed'", b["testOrderId"]).Scan(&reviewed)
			if reviewed == 0 {
				return nil, core.E("result_not_reviewed", 409)
			}
		}
		if _, err := tx.ExecContext(r.Context(), "UPDATE records SET status='signed',signed_by=?,signed_at=?,version=version+1 WHERE id=?", core.ActorFrom(r.Context()).ID, s.stamp(), id); err != nil {
			return nil, err
		}
		if err := cancelSourceTasks(r.Context(), tx, s.E, core.ActorFrom(r.Context()), id, "Superseded by signed clinical revision"); err != nil {
			return nil, err
		}
		var visit string
		if err := tx.QueryRowContext(r.Context(), "SELECT COALESCE(visit_id,'') FROM records WHERE id=?", id).Scan(&visit); err != nil {
			return nil, err
		}
		if err := EmitPostTasks(r.Context(), tx, s.E, core.ActorFrom(r.Context()), visit, false); err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT "+recordCols+" FROM records WHERE id=?", id)
	})
}
func (s *Service) restrictRecord(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version    int64  `json:"version"`
		Restricted bool   `json:"restricted"`
		Reason     string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "record.restrict", id, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if err := core.Version(tx, r.Context(), "records", id, in.Version); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(r.Context(), "UPDATE records SET restricted=?,restriction_reason=?,version=version+1 WHERE id=?", in.Restricted, in.Reason, id); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(r.Context(), "INSERT INTO record_restrictions(id,record_id,restricted,reason,actor_id,created_at) VALUES(?,?,?,?,?,?)", core.ID(), id, in.Restricted, in.Reason, core.ActorFrom(r.Context()).ID, s.stamp()); err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT "+recordCols+" FROM records WHERE id=?", id)
	})
}
func (s *Service) amendRecord(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64           `json:"version"`
		Body    json.RawMessage `json:"body"`
		Reason  string          `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "record.amend", id, in, func(tx *sql.Tx) (any, error) {
		if !required(in.Reason) || !validObject(in.Body) {
			return nil, core.E("invalid_input", 400)
		}
		if err := core.Version(tx, r.Context(), "records", id, in.Version); err != nil {
			return nil, err
		}
		var patient, visit, kind, status string
		if err := tx.QueryRowContext(r.Context(), "SELECT patient_id,COALESCE(visit_id,''),kind,status FROM records WHERE id=?", id).Scan(&patient, &visit, &kind, &status); err != nil {
			return nil, err
		}
		if status != "signed" {
			return nil, core.E("signed_source_required", 409)
		}
		if kind == "external_test_result" {
			return nil, core.E("use_result_revision_workflow", 409)
		}
		if kind == "test_result" {
			return nil, core.E("use_result_revision_workflow", 409)
		}
		var b map[string]any
		json.Unmarshal(in.Body, &b)
		b["amendment"] = map[string]any{"sourceId": id, "reason": in.Reason}
		if kind == "vaccination" {
			if err := preserveAdministration(r.Context(), tx, id, b); err != nil {
				return nil, err
			}
		}
		return s.insertRecord(r.Context(), tx, core.ActorFrom(r.Context()), recordInput{patient, visit, kind, json.RawMessage(core.JSON(b))}, id)
	})
}
func (s *Service) finalize(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version  int64 `json:"version"`
		ExitRoom bool  `json:"exitRoom,omitempty"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	if in.ExitRoom && (core.ActorFrom(r.Context()).Portal != "staff" || !core.ActorFrom(r.Context()).Can("clinical.sign")) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	if in.ExitRoom {
		r = r.WithContext(staffCommandAuthority(r.Context(), "clinical.sign", nil))
	}
	s.command(w, r, "visit.finalize", id, in, func(tx *sql.Tx) (any, error) {
		if err := core.Version(tx, r.Context(), "visits", id, in.Version); err != nil {
			return nil, err
		}
		var finalized sql.NullString
		var status string
		if err := tx.QueryRowContext(r.Context(), "SELECT clinical_finalized_at,status FROM visits WHERE id=?", id).Scan(&finalized, &status); err != nil {
			return nil, err
		}
		if (finalized.Valid && !in.ExitRoom) || status == "cancelled" {
			return nil, core.E("conflict", 409)
		}
		var roomSession string
		if in.ExitRoom {
			if status != "in_room" {
				return nil, core.E("visit_not_in_room", 409)
			}
			if err := tx.QueryRowContext(r.Context(), "SELECT id FROM room_sessions WHERE visit_id=? AND exited_at IS NULL", id).Scan(&roomSession); err != nil {
				return nil, core.E("not_in_room", 409)
			}
		}
		drafts, err := rows(r.Context(), tx, "SELECT id,kind,body FROM records WHERE visit_id=? AND status='draft' AND kind NOT IN ('test_result','external_test_result')", id)
		if err != nil {
			return nil, err
		}
		for _, draft := range drafts {
			if err := validateClinical(draft["kind"].(string), core.JSON(draft["body"])); err != nil {
				return nil, err
			}
		}
		stamp := s.stamp()
		if _, err := tx.ExecContext(r.Context(), "UPDATE records SET status='signed',signed_by=?,signed_at=?,version=version+1 WHERE visit_id=? AND status='draft' AND kind NOT IN ('test_result','external_test_result')", core.ActorFrom(r.Context()).ID, stamp, id); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(r.Context(), "UPDATE visits SET clinical_finalized_at=COALESCE(clinical_finalized_at,?),version=version+1 WHERE id=?", stamp, id); err != nil {
			return nil, err
		}
		if in.ExitRoom {
			if _, err := tx.ExecContext(r.Context(), "UPDATE room_sessions SET exited_at=?,exited_by=? WHERE id=?", stamp, core.ActorFrom(r.Context()).ID, roomSession); err != nil {
				return nil, err
			}
			if _, err := tx.ExecContext(r.Context(), "UPDATE visits SET status='post_consultation' WHERE id=?", id); err != nil {
				return nil, err
			}
		}
		for _, draft := range drafts {
			if err := cancelSourceTasks(r.Context(), tx, s.E, core.ActorFrom(r.Context()), draft["id"].(string), "Superseded by finalized clinical revision"); err != nil {
				return nil, err
			}
		}
		if err := EmitPostTasks(r.Context(), tx, s.E, core.ActorFrom(r.Context()), id, false); err != nil {
			return nil, err
		}
		if finalized.Valid {
			stamp = finalized.String
		}
		out := map[string]any{"id": id, "clinicalFinalizedAt": stamp, "version": in.Version + 1}
		if in.ExitRoom {
			out["status"] = "post_consultation"
		}
		return out, nil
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
		return one(r.Context(), tx, "SELECT * FROM test_orders WHERE id=?", id)
	})
}
func (s *Service) updateOrder(w http.ResponseWriter, r *http.Request, action string) {
	var in struct {
		Version    int64           `json:"version"`
		Result     json.RawMessage `json:"result"`
		Restricted bool            `json:"restricted"`
		Reason     string          `json:"reason"`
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
		var wasRestricted bool
		if err := tx.QueryRowContext(ctx, "SELECT status,patient_id,COALESCE(visit_id,''),restricted FROM test_orders WHERE id=?", id).Scan(&status, &patient, &visit, &wasRestricted); err != nil {
			return nil, err
		}
		switch action {
		case "result":
			if (status != "ordered" && status != "resulted" && status != "reviewed" && status != "result_received") || !validObject(in.Result) {
				return nil, core.E("invalid_input", 400)
			}
			if status != "ordered" && !required(in.Reason) {
				return nil, core.E("result_revision_reason_required", 400)
			}
			source := ""
			err := tx.QueryRowContext(ctx, "SELECT id FROM records WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? ORDER BY COALESCE(json_extract(body,'$.orderVersion'),0) DESC,created_at DESC,id DESC LIMIT 1", id).Scan(&source)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, "UPDATE records SET status='superseded',version=version+1 WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? AND status='draft'", id); err != nil {
				return nil, err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE test_orders SET result=?,status='resulted',reviewed_by=NULL,reviewed_at=NULL,version=version+1 WHERE id=?", string(in.Result), id); err != nil {
				return nil, err
			}
			_, err = s.insertRecord(ctx, tx, core.ActorFrom(ctx), recordInput{patient, visit, "test_result", json.RawMessage(core.JSON(map[string]any{"testOrderId": id, "result": in.Result, "orderVersion": in.Version + 1, "revisionReason": in.Reason}))}, source)
			if err != nil {
				return nil, err
			}
		case "review":
			if status != "resulted" {
				return nil, core.E("conflict", 409)
			}
			if in.Restricted != wasRestricted && !core.ActorFrom(ctx).Can("clinical.restrict") {
				return nil, core.E("forbidden", 403)
			}
			stamp := s.stamp()
			if _, err := tx.ExecContext(ctx, "UPDATE test_orders SET status='reviewed',restricted=?,reviewed_by=?,reviewed_at=?,version=version+1 WHERE id=?", in.Restricted, core.ActorFrom(ctx).ID, stamp, id); err != nil {
				return nil, err
			}
			if _, err := tx.ExecContext(ctx, "UPDATE records SET status='signed',restricted=?,signed_by=?,signed_at=?,version=version+1 WHERE kind='test_result' AND json_extract(body,'$.testOrderId')=? AND status='draft'", in.Restricted, core.ActorFrom(ctx).ID, stamp, id); err != nil {
				return nil, err
			}
		case "cancel":
			if status != "ordered" || !required(in.Reason) {
				return nil, core.E("conflict", 409)
			}
			if _, err := tx.ExecContext(ctx, "UPDATE test_orders SET status='cancelled',instructions=instructions||?,version=version+1 WHERE id=?", "\nCancellation: "+in.Reason, id); err != nil {
				return nil, err
			}
		}
		return one(ctx, tx, "SELECT * FROM test_orders WHERE id=?", id)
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
		return one(r.Context(), tx, "SELECT * FROM test_orders WHERE id=?", id)
	})
}

func (s *Service) completeTask(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version     int64           `json:"version"`
		Status      string          `json:"status"`
		Result      json.RawMessage `json:"result"`
		Reason      string          `json:"reason"`
		ContainerID string          `json:"containerId"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "task.complete", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if err := core.Version(tx, ctx, "tasks", id, in.Version); err != nil {
			return nil, err
		}
		var status, kind, body, patient, visit string
		if err := tx.QueryRowContext(ctx, "SELECT status,kind,body,patient_id,COALESCE(visit_id,'') FROM tasks WHERE id=?", id).Scan(&status, &kind, &body, &patient, &visit); err != nil {
			return nil, err
		}
		if status != "pending" || (in.Status != "completed" && in.Status != "declined" && in.Status != "cancelled") || !validObject(in.Result) {
			return nil, core.E("invalid_input", 400)
		}
		if in.Status != "completed" && !required(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if kind == "followup" {
			if in.Status == "completed" {
				var linked int
				if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM task_appointments l JOIN appointments a ON a.id=l.appointment_id WHERE l.task_id=? AND l.active=1 AND a.status<>'cancelled'", id).Scan(&linked); err != nil {
					return nil, err
				}
				if linked != 1 {
					return nil, core.E("task_booking_required", 409)
				}
			} else {
				event := "declined"
				if in.Status == "cancelled" {
					event = "task_cancelled"
				}
				if err := s.followupDispositionHistoryTx(ctx, tx, id, "", event, in.Reason); err != nil {
					return nil, err
				}
			}
		}
		if kind == "followup_review" && !required(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		if (kind == "vaccine" || kind == "vaccination" || kind == "administer_vaccine") && in.Status == "completed" {
			a := core.ActorFrom(ctx)
			if (!a.Can("clinical.create") && !a.Can("vaccinations.administer")) || (!a.Can("stock.manage") && !a.Can("vaccinations.administer")) {
				return nil, core.E("forbidden", 403)
			}
			details, result, err := s.taskVaccineOrder(ctx, tx, id, patient, visit, body, in.Result)
			if err != nil {
				return nil, err
			}
			if required(in.Reason) {
				details.DiscrepancyReason = in.Reason
			}
			if _, err := s.administer(ctx, tx, a, administrationInput{patient, visit, details.ProductID, in.ContainerID, details.Quantity, result, details.DiscrepancyReason}); err != nil {
				return nil, err
			}
		}
		if _, err := tx.ExecContext(ctx, "UPDATE tasks SET status=?,result=?,reason=?,completed_by=?,completed_at=?,version=version+1 WHERE id=?", in.Status, string(in.Result), in.Reason, core.ActorFrom(ctx).ID, s.stamp(), id); err != nil {
			return nil, err
		}
		return one(ctx, tx, "SELECT * FROM tasks WHERE id=?", id)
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
