package clinic

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"strings"
	"time"
)

type ExternalResult struct {
	RecordVersion          int64           `json:"recordVersion"`
	Restricted             bool            `json:"restricted"`
	ID                     string          `json:"id"`
	PatientID              string          `json:"patientId"`
	PatientNumber          string          `json:"patientNumber"`
	CanonicalPatientNumber string          `json:"canonicalPatientNumber"`
	VisitID                string          `json:"visitId"`
	Name                   string          `json:"name"`
	Category               string          `json:"category"`
	TestDate               string          `json:"testDate"`
	Source                 string          `json:"source"`
	Provider               string          `json:"provider"`
	Status                 string          `json:"status"`
	RecordID               string          `json:"recordId"`
	SourceID               string          `json:"sourceId"`
	Result                 json.RawMessage `json:"result"`
	Version                int64           `json:"version"`
	AttachmentIDs          []string        `json:"attachmentIds"`
}
type externalInput struct {
	AttachmentIDs []string        `json:"attachmentIds,omitempty"`
	PatientID     string          `json:"patientId"`
	VisitID       string          `json:"visitId"`
	Name          string          `json:"name"`
	Category      string          `json:"category"`
	TestDate      string          `json:"testDate"`
	Source        string          `json:"source"`
	Provider      string          `json:"provider"`
	Result        json.RawMessage `json:"result"`
	Version       int64           `json:"version"`
	Reason        string          `json:"reason"`
	Restricted    bool            `json:"restricted"`
}

const externalCols = `x.id,x.patient_id,COALESCE(x.visit_id,''),x.name,x.category,x.test_date,x.source,x.provider,x.status,x.record_id,COALESCE(x.source_id,''),x.result,x.version,r.restricted,r.version`

func externalGet(ctx context.Context, q queryer, id string) (ExternalResult, error) {
	var x ExternalResult
	var raw string
	var canonicalNumber sql.NullString
	err := q.QueryRowContext(ctx, "SELECT "+externalCols+","+identity.PatientNumberFields+" FROM external_results x JOIN records r ON r.id=x.record_id JOIN patients p ON p.id=x.patient_id WHERE x.id=? AND r.kind='external_test_result' AND "+core.ExternalRecordIntegrity, id).Scan(&x.ID, &x.PatientID, &x.VisitID, &x.Name, &x.Category, &x.TestDate, &x.Source, &x.Provider, &x.Status, &x.RecordID, &x.SourceID, &raw, &x.Version, &x.Restricted, &x.RecordVersion, &x.PatientNumber, &canonicalNumber)
	if err == sql.ErrNoRows {
		return x, core.E("not_found", 404)
	}
	if err != nil {
		return x, err
	}
	x.Result = json.RawMessage(raw)
	x.CanonicalPatientNumber = canonicalNumber.String
	x.AttachmentIDs = []string{}
	rs, err := q.QueryContext(ctx, `WITH RECURSIVE chain(id,source_id) AS (
 SELECT id,source_id FROM external_results WHERE id=?
 UNION SELECT n.id,n.source_id FROM external_results n JOIN chain c ON n.source_id=c.id OR c.source_id=n.id
 ) SELECT a.id FROM attachments a JOIN external_result_files f ON f.attachment_id=a.id
 WHERE a.patient_id=? AND a.record_id IS NULL AND a.test_order_id IS NULL
 AND f.external_result_id IN (SELECT id FROM chain)
 AND (f.external_result_id=? OR EXISTS(SELECT 1 FROM records r,json_each(r.body,'$.attachmentIds') j WHERE r.id=? AND j.value=a.id))
 ORDER BY a.created_at,a.id`, id, x.PatientID, id, x.RecordID)
	if err != nil {
		return x, err
	}
	defer rs.Close()
	for rs.Next() {
		var id string
		if err = rs.Scan(&id); err != nil {
			return x, err
		}
		x.AttachmentIDs = append(x.AttachmentIDs, id)
	}
	return x, rs.Err()
}
func (s *Service) registerExternalResults(mux *http.ServeMux, mw core.Middleware) {
	for _, portal := range []string{"staff", "guardian"} {
		guardian := portal == "guardian"
		s.route(mux, mw, "GET", portal+"/external-results", "clinical.read|results.capture", guardian, s.externalRead)
		s.route(mux, mw, "GET", portal+"/external-results/{id}", "clinical.read|results.capture", guardian, s.externalRead)
	}
	s.route(mux, mw, "POST", "staff/external-results", "results.capture", false, func(w http.ResponseWriter, r *http.Request) { s.externalWrite(w, r, "capture") })
	s.route(mux, mw, "POST", "staff/external-results/{id}/correct", "results.capture", false, func(w http.ResponseWriter, r *http.Request) { s.externalWrite(w, r, "correct") })
}
func (s *Service) externalRead(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	where := "r.kind='external_test_result' AND " + core.ExternalRecordIntegrity
	args := []any{}
	if a.Portal == "guardian" {
		where += " AND " + core.ExternalGuardianRecord + " AND EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id=x.patient_id AND b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1)"
		args = append(args, a.ID)
	}
	if p := r.URL.Query().Get("patientId"); p != "" {
		if a.Portal == "guardian" {
			where += " AND x.patient_id=?"
		} else {
			root, err := staffFamilyRoot(r.Context(), s.E.DB, p)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			p = root
			where += " AND x.patient_id IN " + staffPatientFamily
		}
		args = append(args, p)
	}
	if v := r.URL.Query().Get("visitId"); v != "" {
		where += " AND x.visit_id=?"
		args = append(args, v)
	}
	if id := r.PathValue("id"); id != "" {
		where += " AND x.id=?"
		args = append(args, id)
	}
	limit, offset := 1, 0
	if r.PathValue("id") == "" {
		// Lists show each result once; copies retained by corrections made
		// before results were overwritten in place stay out of view.
		where += " AND x.status<>'superseded'"
		var err error
		limit, offset, err = core.ParsePage(r)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	args = append(args, limit+1, offset)
	list, err := rows(r.Context(), s.E.DB, "SELECT x.id FROM external_results x JOIN records r ON r.id=x.record_id WHERE "+where+" ORDER BY x.created_at DESC,x.id DESC LIMIT ? OFFSET ?", args...)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out := []ExternalResult{}
	for _, row := range list {
		x, e := externalGet(r.Context(), s.E.DB, row["id"].(string))
		if e != nil {
			core.Fail(w, r, e)
			return
		}
		out = append(out, x)
	}
	if r.PathValue("id") != "" {
		if len(out) == 0 {
			core.Fail(w, r, core.E("not_found", 404))
			return
		}
		core.Reply(w, 200, out[0])
		return
	}
	core.ReplyPage(w, limit, offset, out)
}
func validExternal(in externalInput) bool {
	if strings.TrimSpace(in.Name) == "" || len(in.Name) > 200 || strings.TrimSpace(in.Category) == "" || len(in.Category) > 80 || len(in.Source) > 500 || len(in.Provider) > 500 || !validObject(in.Result) {
		return false
	}
	if in.TestDate != "" {
		if _, err := time.Parse("2006-01-02", in.TestDate); err != nil {
			return false
		}
	}
	return true
}
func (s *Service) externalWrite(w http.ResponseWriter, r *http.Request, action string) {
	var in externalInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	resource := id
	if action == "capture" {
		resource = in.PatientID
	}
	// Session middleware composes live permissions with this exact identity check
	// before cached replies; version/state checks remain inside the mutation.
	ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
		if action == "capture" {
			return visitPatient(r.Context(), tx, in.PatientID, in.VisitID)
		}
		_, err := externalGet(r.Context(), tx, id)
		return err
	})
	r = r.WithContext(ctx)
	s.command(w, r, "external."+action, resource, in, func(tx *sql.Tx) (any, error) {
		a := core.ActorFrom(ctx)
		var old ExternalResult
		var err error
		if action != "capture" {
			old, err = externalGet(ctx, tx, id)
			if err != nil {
				return nil, err
			}
			if old.Version != in.Version {
				return nil, core.E("conflict", 409)
			}
		}
		if action == "correct" {
			if old.Status != "captured" || len(in.Reason) > 2000 {
				return nil, core.E("conflict", 409)
			}
			if in.PatientID != "" && in.PatientID != old.PatientID || in.VisitID != "" && in.VisitID != old.VisitID {
				return nil, core.E("invalid_input", 400)
			}
			in.PatientID, in.VisitID = old.PatientID, old.VisitID
			if strings.TrimSpace(in.Reason) == "" {
				in.Reason = "Result updated"
			}
			if in.Name == "" {
				in.Name = old.Name
			}
			if in.Category == "" {
				in.Category = old.Category
			}
			if in.TestDate == "" {
				in.TestDate = old.TestDate
			}
			if in.Source == "" {
				in.Source = old.Source
			}
			if in.Provider == "" {
				in.Provider = old.Provider
			}
		}
		if !validExternal(in) {
			return nil, core.E("invalid_input", 400)
		}
		if len(in.AttachmentIDs) > 40 {
			return nil, core.E("invalid_input", 400)
		}
		seen := map[string]bool{}
		for _, file := range in.AttachmentIDs {
			if seen[file] || !a.Can("attachments.upload") {
				return nil, core.E("invalid_input", 400)
			}
			seen[file] = true
			var n int
			if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM attachments f WHERE f.id=? AND f.patient_id=? AND f.uploaded_by=? AND f.size>0 AND f.record_id IS NULL AND f.test_order_id IS NULL AND NOT EXISTS(SELECT 1 FROM external_result_files ef WHERE ef.attachment_id=f.id) AND NOT EXISTS(SELECT 1 FROM payment_reports p WHERE p.proof_id=f.id)`, file, in.PatientID, a.ID).Scan(&n); err != nil {
				return nil, err
			}
			if n != 1 {
				return nil, core.E("invalid_attachment", 400)
			}
		}
		in.AttachmentIDs = append(in.AttachmentIDs, old.AttachmentIDs...)
		if !core.ResultHasContent(in.Result) && len(in.AttachmentIDs) == 0 {
			return nil, core.E("result_content_required", 400)
		}
		if err = visitPatient(ctx, tx, in.PatientID, in.VisitID); err != nil {
			return nil, err
		}
		// A correction overwrites the saved result and its clinical record in
		// place; no earlier copy is kept beside it.
		next := id
		if action == "capture" {
			next = core.ID()
		}
		body := map[string]any{"externalResultId": next, "name": in.Name, "category": in.Category, "testDate": in.TestDate, "source": in.Source, "provider": in.Provider, "result": in.Result, "revisionReason": in.Reason, "attachmentIds": in.AttachmentIDs}
		if action == "correct" {
			res, err := tx.ExecContext(ctx, `UPDATE external_results SET name=?,category=?,test_date=?,source=?,provider=?,result=?,reason=?,version=version+1 WHERE id=? AND version=? AND status='captured'`, in.Name, in.Category, in.TestDate, in.Source, in.Provider, string(in.Result), in.Reason, id, in.Version)
			if err != nil {
				return nil, err
			}
			if n, err := res.RowsAffected(); err != nil || n != 1 {
				return nil, core.E("conflict", 409)
			}
			if _, err = tx.ExecContext(ctx, "UPDATE records SET body=?,version=version+1 WHERE id=? AND kind='external_test_result' AND status='saved'", core.JSON(body), old.RecordID); err != nil {
				return nil, err
			}
		} else {
			record, err := s.insertRecord(ctx, tx, a, recordInput{in.PatientID, in.VisitID, "external_test_result", json.RawMessage(core.JSON(body))}, "")
			if err != nil {
				return nil, err
			}
			if _, err = tx.ExecContext(ctx, `INSERT INTO external_results(id,patient_id,visit_id,name,category,test_date,source,provider,result,record_id,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, next, in.PatientID, nullable(in.VisitID), in.Name, in.Category, in.TestDate, in.Source, in.Provider, string(in.Result), record["id"].(string), in.Reason, a.ID, s.stamp()); err != nil {
				return nil, err
			}
		}
		for _, file := range in.AttachmentIDs {
			if seen[file] {
				_, err = tx.ExecContext(ctx, `INSERT INTO external_result_files(attachment_id,external_result_id) VALUES(?,?)`, file, next)
			}
			if err != nil {
				return nil, err
			}
		}
		return externalGet(ctx, tx, next)
	})
}
