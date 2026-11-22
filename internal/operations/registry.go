package operations

import (
	"context"
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/identity"
	"net/http"
	"strings"
	"time"
)

const patientNumberFields = identity.PatientNumberFields

// Match the verified links exposed by patientGuardianContacts, including links
// retained on merged identities, without loading contact details for each row.
const patientGuardianPresenceFields = `EXISTS(
 SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id
 WHERE b.patient_id IN (
  WITH RECURSIVE linked_family(id) AS (
   SELECT p.id UNION SELECT child.id FROM patients child JOIN linked_family parent ON child.canonical_id=parent.id
  ) SELECT id FROM linked_family
 ) AND u.portal='guardian' AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>''
) AS has_linked_guardians`

func (s *Service) registry(m *http.ServeMux, mw core.Middleware) {
	s.route(m, mw, "GET", "staff/patients", "patients.read", s.patients)
	s.route(m, mw, "POST", "staff/patients", "patients.register", s.createPatient)
	s.route(m, mw, "POST", "staff/patients/national-id-check", "patients.register", s.checkPatientNationalID)
	s.route(m, mw, "GET", "staff/patients/{id}", "patients.read", s.patient)
	s.route(m, mw, "GET", "staff/patients/{id}/attended-visits", "guardians.manage", s.attendedBindingVisits)
	s.route(m, mw, "GET", "staff/patients/{id}/history", "patients.read", func(w http.ResponseWriter, r *http.Request) {
		if _, err := one(r.Context(), s.e.DB, "SELECT id FROM patients WHERE id=?", r.PathValue("id")); err != nil {
			core.Fail(w, r, err)
			return
		}
		out, err := pageRows(w, r, s.e.DB, "SELECT * FROM registry_history WHERE patient_id=? ORDER BY created_at DESC,id DESC", r.PathValue("id"))
		core.Handle(w, r, out, err)
	})
	s.route(m, mw, "PUT", "staff/patients/{id}", "patients.register", s.updatePatient)
	s.route(m, mw, "GET", "staff/patients/{id}/duplicates", "patients.read", s.duplicates)
	s.route(m, mw, "POST", "staff/patients/{id}/merge", "patients.merge", s.merge)
	s.route(m, mw, "GET", "staff/patients/{id}/merge-preview", "patients.merge", s.mergePreview)
	s.route(m, mw, "GET", "staff/patients/{id}/merge-visits", "patients.merge", s.mergeVisits)
	s.route(m, mw, "GET", "staff/guardians", "guardians.manage", func(w http.ResponseWriter, r *http.Request) {
		search := "%" + r.URL.Query().Get("search") + "%"
		out, err := pageRows(w, r, s.e.DB, "SELECT id,name,username,phone,address,identity,active,created_at FROM users WHERE portal='guardian' AND (name LIKE ? OR phone LIKE ? OR username LIKE ?) ORDER BY created_at DESC,id DESC", search, search, search)
		core.Handle(w, r, out, err)
	})
	s.route(m, mw, "GET", "staff/child-requests", "guardians.manage", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("countOnly") == "true" {
			var pending int
			err := s.e.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM child_requests WHERE status='pending'").Scan(&pending)
			core.Handle(w, r, map[string]any{"pending": pending}, err)
			return
		}
		where, args := "1=1", []any{}
		if status := r.URL.Query().Get("status"); status != "" && status != "all" {
			if status != "pending" && status != "verified" {
				core.Fail(w, r, core.E("invalid_input", 400))
				return
			}
			where += " AND cr.status=?"
			args = append(args, status)
		}
		if search := strings.TrimSpace(r.URL.Query().Get("search")); search != "" {
			where += " AND (cr.name LIKE ? OR u.name LIKE ? OR u.phone LIKE ?)"
			pattern := "%" + search + "%"
			args = append(args, pattern, pattern, pattern)
		}
		out, err := pageRows(w, r, s.e.DB, "SELECT cr.*,u.name AS guardian_name,u.phone AS guardian_phone FROM child_requests cr JOIN users u ON u.id=cr.guardian_id WHERE "+where+" ORDER BY cr.created_at DESC,cr.id DESC", args...)
		core.Handle(w, r, out, err)
	})
	s.route(m, mw, "GET", "staff/bindings", "guardians.manage", func(w http.ResponseWriter, r *http.Request) {
		where, args := "1=1", []any{}
		for field, col := range map[string]string{"patientId": "b.patient_id", "guardianId": "b.guardian_id"} {
			if v := r.URL.Query().Get(field); v != "" {
				where += " AND " + col + "=?"
				args = append(args, v)
			}
		}
		out, err := pageRows(w, r, s.e.DB, "SELECT b.*,u.name AS guardian_name,p.name AS patient_name,COALESCE(CAST(n.number AS TEXT),'') AS patient_number,p.dob AS patient_dob,p.gender AS patient_gender FROM bindings b JOIN users u ON u.id=b.guardian_id JOIN patients p ON p.id=b.patient_id LEFT JOIN patient_numbers n ON n.patient_id=p.id WHERE "+where+" ORDER BY b.verified_at DESC,b.id DESC", args...)
		core.Handle(w, r, out, err)
	})
	s.route(m, mw, "POST", "staff/bindings", "guardians.manage", s.createBinding)
	s.route(m, mw, "POST", "staff/bindings/{id}/revoke", "guardians.manage", s.revokeBinding)
	s.route(m, mw, "GET", "guardian/children", "patients.read", s.children)
	s.route(m, mw, "POST", "guardian/children", "patients.register", s.childRequest)
	s.route(m, mw, "PUT", "guardian/children/{id}/demographics", "patients.register", s.guardianDemographics)
	s.route(m, mw, "GET", "staff/workflow-settings", "patients.read", func(w http.ResponseWriter, r *http.Request) {
		out, err := s.settings(r.Context(), s.e.DB)
		core.Handle(w, r, out, err)
	})

}
func (s *Service) patients(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("view") == "count" {
		var count int64
		err := s.e.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM patients WHERE canonical_id IS NULL").Scan(&count)
		core.Handle(w, r, map[string]any{"count": count}, err)
		return
	}
	if r.URL.Query().Get("paging") == "cursor" || r.URL.Query().Has("cursor") {
		s.patientsCursor(w, r)
		return
	}
	search := identity.NormalizeSearch(r.URL.Query().Get("search"))
	// A complete public reference must remain first even when many newer phone
	// numbers contain the same digit. Other matches retain ordinary fuzzy search.
	const reference = `WITH RECURSIVE reference(id,canonical_id) AS (
 SELECT p.id,p.canonical_id FROM patient_numbers n JOIN patients p ON p.id=n.patient_id WHERE n.number=? AND CAST(n.number AS TEXT)=?
 UNION SELECT p.id,p.canonical_id FROM patients p JOIN reference ref ON p.id=ref.canonical_id
 ) `
	if match, indexed := identity.SearchTrigramQuery(search); indexed {
		statement := reference + `, candidates(id) AS (
 SELECT t.patient_id FROM patient_search_fts f JOIN patient_search_terms t ON t.rowid=f.rowid WHERE patient_search_fts MATCH ? AND instr(t.normalized_text,?)>0
 UNION SELECT id FROM reference WHERE canonical_id IS NULL
 ) SELECT p.*,` + patientNumberFields + `,` + patientGuardianPresenceFields + ` FROM candidates c CROSS JOIN patients p ON p.id=c.id WHERE p.canonical_id IS NULL ORDER BY CASE WHEN p.id IN (SELECT id FROM reference WHERE canonical_id IS NULL) THEN 0 ELSE 1 END,p.created_at DESC,p.id DESC`
		out, err := pageRows(w, r, s.e.DB, statement, search, search, match, search)
		core.Handle(w, r, out, err)
		return
	}
	out, err := pageRows(w, r, s.e.DB, reference+"SELECT p.*,"+patientNumberFields+","+patientGuardianPresenceFields+" FROM patients p LEFT JOIN patient_search_terms t ON t.patient_id=p.id WHERE p.canonical_id IS NULL AND (?='' OR p.id IN (SELECT id FROM reference WHERE canonical_id IS NULL) OR instr(COALESCE(t.normalized_text,''),?)>0) ORDER BY CASE WHEN p.id IN (SELECT id FROM reference WHERE canonical_id IS NULL) THEN 0 ELSE 1 END,p.created_at DESC,p.id DESC", search, search, search, search)
	core.Handle(w, r, out, err)
}

type patientInput struct {
	Version            int64            `json:"version"`
	Name               string           `json:"name"`
	DOB                string           `json:"dob"`
	DOBEstimated       *bool            `json:"dobEstimated,omitempty"`
	Age                *patientAgeInput `json:"age,omitempty"`
	Gender             string           `json:"gender"`
	NationalID         *string          `json:"nationalId,omitempty"`
	Phone              string           `json:"phone"`
	Address            string           `json:"address"`
	Guardians          []map[string]any `json:"guardians"`
	Contacts           []map[string]any `json:"contacts"`
	Temporary          bool             `json:"temporary"`
	IdentityReason     string           `json:"identityReason"`
	DuplicateReason    string           `json:"duplicateReason"`
	DuplicateConfirmed bool             `json:"duplicateConfirmed,omitempty"`
	Reason             string           `json:"reason"`
}

func (s *Service) validPatient(in *patientInput) error {
	return s.validatePatient(in, true)
}
func (s *Service) validatePatient(in *patientInput, requirePhone bool) error {
	if err := s.resolvePatientNationalID(in); err != nil {
		return err
	}
	if err := s.resolvePatientAge(in); err != nil {
		return err
	}
	in.Name = strings.TrimSpace(in.Name)
	if !req(in.Name) || len(in.Name) > 200 || len(in.Phone) > 30 || len(in.Address) > 2000 || (in.Gender != "male" && in.Gender != "female" && in.Gender != "unknown") {
		return core.E("invalid_input", 400)
	}
	if in.DOB == "" {
		if in.DOBEstimated != nil && *in.DOBEstimated {
			return core.E("invalid_date_of_birth", 400)
		}
		if !in.Temporary {
			return core.E("date_of_birth_required", 400)
		}
	} else {
		date, err := time.Parse("2006-01-02", in.DOB)
		loc, locErr := time.LoadLocation("Africa/Cairo")
		if locErr != nil {
			return locErr
		}
		if err != nil || in.DOB > s.e.Now().In(loc).Format("2006-01-02") || date.Before(time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)) {
			return core.E("invalid_date_of_birth", 400)
		}
	}
	if in.Temporary && !req(in.IdentityReason) {
		return core.E("identity_reason_required", 400)
	}
	if in.Guardians == nil {
		in.Guardians = []map[string]any{}
	}
	if in.Contacts == nil {
		in.Contacts = []map[string]any{}
	}
	if len(in.Guardians) > 20 || len(in.Contacts) > 20 {
		return core.E("invalid_input", 400)
	}
	if (requirePhone && !req(in.Phone) && !in.Temporary) || (req(in.Phone) && !validContactPhone(in.Phone)) {
		return core.E("invalid_phone", 400)
	}
	for _, list := range [][]map[string]any{in.Guardians, in.Contacts} {
		for _, contact := range list {
			for field, limit := range map[string]int{"name": 200, "relationship": 100, "phone": 30, "address": 2000, "identity": 500} {
				value, present := contact[field]
				if !present {
					if field == "name" || field == "relationship" {
						return core.E("invalid_contact", 400)
					}
					continue
				}
				text, ok := value.(string)
				if !ok || len(text) > limit || ((field == "name" || field == "relationship") && !req(text)) || (field == "phone" && req(text) && !validContactPhone(text)) {
					return core.E("invalid_contact", 400)
				}
			}
		}
	}
	return nil
}
func validContactPhone(value string) bool {
	value = strings.TrimSpace(value)
	digits := 0
	for i, c := range value {
		if c >= '0' && c <= '9' {
			digits++
			continue
		}
		if c == ' ' || (c == '+' && i == 0) {
			continue
		}
		return false
	}
	return digits >= 8 && digits <= 15
}
func duplicateRows(ctx context.Context, q queryer, id, name, dob, phone, nationalID string) ([]map[string]any, error) {
	return rows(ctx, q, "SELECT p.*,"+patientNumberFields+" FROM patients p WHERE p.id<>? AND p.canonical_id IS NULL AND ((p.name=? AND p.dob=? AND p.dob<>'') OR (p.phone=? AND p.phone<>'') OR (p.national_id=? AND p.national_id<>'')) ORDER BY p.name,p.id", id, name, dob, phone, nationalID)
}
func (s *Service) createPatient(w http.ResponseWriter, r *http.Request) {
	var in patientInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "patient.create", "patients", in, func(tx *sql.Tx) (any, error) {
		if err := s.validPatient(&in); err != nil {
			return nil, err
		}
		if err := requireUniquePatientNationalID(r.Context(), tx, "", patientNationalID(in)); err != nil {
			return nil, err
		}
		duplicates, err := duplicateRows(r.Context(), tx, "", in.Name, in.DOB, in.Phone, patientNationalID(in))
		if err != nil {
			return nil, err
		}
		if len(duplicates) > 0 && !req(in.DuplicateReason) && !in.DuplicateConfirmed {
			matches := []map[string]any{}
			if core.ActorFrom(r.Context()).Can("patients.read") {
				for _, duplicate := range duplicates {
					match := map[string]any{}
					for _, field := range []string{"id", "name", "dob", "dobEstimated", "gender", "nationalId", "phone", "address", "contacts", "patientNumber", "canonicalPatientNumber"} {
						match[field] = duplicate[field]
					}
					matches = append(matches, match)
				}
			}
			return nil, core.WithDetails(core.E("possible_duplicate", 409), map[string]any{"matches": matches})
		}
		id := core.ID()
		estimated := resolvedDOBEstimated(in, nil)
		in.DOBEstimated = &estimated
		_, err = tx.ExecContext(r.Context(), "INSERT INTO patients(id,name,dob,dob_estimated,gender,national_id,phone,address,guardians,contacts,temporary,identity_reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", id, in.Name, in.DOB, estimated, in.Gender, patientNationalID(in), in.Phone, in.Address, core.JSON(in.Guardians), core.JSON(in.Contacts), in.Temporary, in.IdentityReason, s.now())
		if err != nil {
			return nil, err
		}
		if err = s.history(r.Context(), tx, id, map[string]any{"action": "create", "duplicateReason": in.DuplicateReason, "duplicateConfirmed": in.DuplicateConfirmed, "snapshot": in}); err != nil {
			return nil, err
		}
		if err := identity.RefreshPatientSearch(r.Context(), tx, id); err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT p.*,"+patientNumberFields+" FROM patients p WHERE p.id=?", id)
	})
}
func (s *Service) history(ctx context.Context, tx *sql.Tx, id string, body any) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES(?,?,?,?,?)", core.ID(), id, core.JSON(body), core.ActorFrom(ctx).ID, s.now())
	return err
}
func (s *Service) patient(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	out, err := one(r.Context(), s.e.DB, "SELECT p.*,"+patientNumberFields+" FROM patients p WHERE p.id=?", id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out["linkedGuardians"], err = patientGuardianContacts(r.Context(), s.e.DB, id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	history, err := pageRows(w, r, s.e.DB, "SELECT * FROM registry_history WHERE patient_id=? ORDER BY created_at DESC,id DESC", id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out["history"] = history
	out["historyHasMore"] = w.Header().Get("X-Has-More") == "true"
	dups, err := duplicateRows(r.Context(), s.e.DB, id, out["name"].(string), out["dob"].(string), out["phone"].(string), out["nationalId"].(string))
	out["duplicates"] = dups
	core.Handle(w, r, out, err)
}

// Patient details expose contact fields for current verified links, without
// requiring or granting access to portal account administration.
func patientGuardianContacts(ctx context.Context, q queryer, id string) ([]map[string]any, error) {
	root, err := canonicalPatient(ctx, q, id)
	if err != nil {
		return nil, err
	}
	linked, err := rows(ctx, q, `SELECT u.id AS guardian_id,u.name,b.relationship,u.phone,u.address FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.patient_id IN `+staffPatientFamily+` AND u.portal='guardian' AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' ORDER BY b.verified_at DESC,b.id DESC`, root)
	if err != nil {
		return nil, err
	}
	contacts := []map[string]any{}
	seen := map[any]bool{}
	for _, contact := range linked {
		guardianID := contact["guardianId"]
		if seen[guardianID] {
			continue
		}
		seen[guardianID] = true
		delete(contact, "guardianId")
		contacts = append(contacts, contact)
	}
	return contacts, nil
}
func (s *Service) duplicates(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	p, err := one(r.Context(), s.e.DB, "SELECT p.*,"+patientNumberFields+" FROM patients p WHERE p.id=?", id)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	out, err := duplicateRows(r.Context(), s.e.DB, id, p["name"].(string), p["dob"].(string), p["phone"].(string), p["nationalId"].(string))
	core.Handle(w, r, out, err)
}
func (s *Service) updatePatient(w http.ResponseWriter, r *http.Request) {
	var in patientInput
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "patient.update", id, in, func(tx *sql.Tx) (any, error) {
		if err := s.validPatient(&in); err != nil {
			return nil, err
		}
		if err := core.Version(tx, r.Context(), "patients", id, in.Version); err != nil {
			return nil, err
		}
		old, err := one(r.Context(), tx, "SELECT p.*,"+patientNumberFields+" FROM patients p WHERE p.id=?", id)
		if err != nil {
			return nil, err
		}
		if old["canonicalId"] != nil {
			return nil, core.E("merged_patient", 409)
		}
		if in.NationalID != nil {
			if err := requireUniquePatientNationalID(r.Context(), tx, id, *in.NationalID); err != nil {
				return nil, err
			}
		}
		estimated := resolvedDOBEstimated(in, old)
		in.DOBEstimated = &estimated
		if err = s.history(r.Context(), tx, id, map[string]any{"action": "amend", "reason": in.Reason, "original": old, "snapshot": in}); err != nil {
			return nil, err
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE patients SET name=?,dob=?,dob_estimated=?,gender=?,national_id=COALESCE(?,national_id),phone=?,address=?,guardians=?,contacts=?,temporary=?,identity_reason=?,version=version+1 WHERE id=?", in.Name, in.DOB, estimated, in.Gender, in.NationalID, in.Phone, in.Address, core.JSON(in.Guardians), core.JSON(in.Contacts), in.Temporary, in.IdentityReason, id)
		if err != nil {
			return nil, err
		}
		if err := identity.RefreshPatientSearch(r.Context(), tx, id); err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT p.*,"+patientNumberFields+" FROM patients p WHERE p.id=?", id)
	})
}
func (s *Service) merge(w http.ResponseWriter, r *http.Request) {
	if !mergeClaimed(core.ActorFrom(r.Context())) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	var in struct {
		TargetID           string `json:"targetId"`
		Version            int64  `json:"version"`
		Reason             string `json:"reason"`
		BindingResolutions []struct {
			BindingID string `json:"bindingId"`
			Action    string `json:"action"`
			Reason    string `json:"reason"`
		} `json:"bindingResolutions"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	reviewToken := r.Header.Get("X-Merge-Review")
	var payload any = in
	if reviewToken != "" {
		payload = struct {
			Input       any    `json:"input"`
			ReviewToken string `json:"reviewToken"`
		}{in, reviewToken}
	}
	s.command(w, r, "patient.merge", id, payload, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if id == in.TargetID {
			return nil, core.E("merge_same_file", 400)
		}
		if !req(in.Reason) {
			return nil, core.E("invalid_input", 400)
		}
		if err := core.Version(tx, ctx, "patients", id, in.Version); err != nil {
			return nil, err
		}
		if err := existsPatient(ctx, tx, id); err != nil {
			return nil, err
		}
		if err := existsPatient(ctx, tx, in.TargetID); err != nil {
			return nil, err
		}
		if err := mergeOpenCheck(ctx, tx, id, in.TargetID); err != nil {
			return nil, err
		}
		if reviewToken != "" {
			review, err := mergeReview(ctx, tx, id, in.TargetID)
			if err != nil {
				return nil, err
			}
			if review["reviewToken"] != reviewToken {
				return nil, core.E("merge_review_changed", 409)
			}
			if len(review["conflicts"].([]string)) > 0 {
				return nil, core.E("merge_review_conflict", 409)
			}
		}
		bindings, err := rows(ctx, tx, "SELECT id FROM bindings WHERE patient_id=? AND revoked_at IS NULL", id)
		if err != nil {
			return nil, err
		}
		resolution := map[string]int{}
		for i, x := range in.BindingResolutions {
			if resolution[x.BindingID] != 0 || !req(x.Reason) || (x.Action != "retain-source" && x.Action != "revoke") {
				return nil, core.E("invalid_binding_resolution", 400)
			}
			resolution[x.BindingID] = i + 1
		}
		if len(resolution) != len(bindings) {
			return nil, core.E("binding_resolution_required", 409)
		}
		for _, b := range bindings {
			index := resolution[b["id"].(string)]
			if index == 0 {
				return nil, core.E("binding_resolution_required", 409)
			}
			decision := in.BindingResolutions[index-1]
			if decision.Action == "revoke" {
				if _, err = tx.ExecContext(ctx, "UPDATE bindings SET revoked_at=?,reason=? WHERE id=?", s.now(), decision.Reason, decision.BindingID); err != nil {
					return nil, err
				}
			}
		}
		if err = s.history(ctx, tx, id, map[string]any{"action": "merge", "targetId": in.TargetID, "reason": in.Reason, "bindingResolutions": in.BindingResolutions}); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE patients SET canonical_id=?,version=version+1 WHERE id=?", in.TargetID, id); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO merges(id,source_id,target_id,actor_id,reason,created_at) VALUES(?,?,?,?,?,?)", core.ID(), id, in.TargetID, core.ActorFrom(ctx).ID, in.Reason, s.now()); err != nil {
			return nil, err
		}
		if err := identity.RefreshPatientSearch(ctx, tx, id); err != nil {
			return nil, err
		}
		return map[string]any{"id": id, "targetId": in.TargetID}, nil
	})
}
func (s *Service) createBinding(w http.ResponseWriter, r *http.Request) {
	var in struct {
		GuardianID   string `json:"guardianId"`
		PatientID    string `json:"patientId"`
		Relationship string `json:"relationship"`
		EvidenceNote string `json:"evidenceNote"`
		VisitID      string `json:"visitId"`
		InPerson     bool   `json:"inPerson"`
		RequestID    string `json:"requestId"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "binding.verify", in.PatientID, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		// The evidence note is optional; an attended visit, the relationship and
		// the in-person confirmation remain required.
		in.EvidenceNote = strings.TrimSpace(in.EvidenceNote)
		if !req(in.Relationship) || !req(in.VisitID) || !in.InPerson {
			return nil, core.E("identity_evidence_required", 400)
		}
		if err := existsPatient(ctx, tx, in.PatientID); err != nil {
			return nil, err
		}
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE id=? AND portal='guardian' AND active=1", in.GuardianID).Scan(&n); err != nil {
			return nil, err
		}
		if n != 1 {
			return nil, core.E("not_found", 404)
		}
		var identity string
		if err := tx.QueryRowContext(ctx, "SELECT identity FROM users WHERE id=?", in.GuardianID).Scan(&identity); err != nil {
			return nil, err
		}
		if !req(identity) {
			return nil, core.E("guardian_identity_required", 400)
		}
		var visitPatient, visitStatus, arrivedAt string
		err := tx.QueryRowContext(ctx, "SELECT patient_id,status,arrived_at FROM visits WHERE id=?", in.VisitID).Scan(&visitPatient, &visitStatus, &arrivedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("verification_visit_required", 400)
		}
		if err != nil {
			return nil, err
		}
		arrived, err := timeValue(arrivedAt)
		if err != nil {
			return nil, err
		}
		if visitPatient != in.PatientID || visitStatus == "cancelled" || visitStatus == "no_show" || arrived.After(s.e.Now()) {
			return nil, core.E("verification_visit_invalid", 400)
		}
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings WHERE guardian_id=? AND patient_id=? AND revoked_at IS NULL", in.GuardianID, in.PatientID).Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("binding_exists", 409)
		}
		if in.RequestID != "" {
			if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM child_requests WHERE id=? AND guardian_id=? AND status='pending'", in.RequestID, in.GuardianID).Scan(&n); err != nil {
				return nil, err
			}
			if n != 1 {
				return nil, core.E("invalid_child_request", 409)
			}
		}
		id := core.ID()
		if _, err := tx.ExecContext(ctx, "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note,verification_visit_id) VALUES(?,?,?,?,?,?,?,?)", id, in.GuardianID, in.PatientID, in.Relationship, core.ActorFrom(ctx).ID, s.now(), in.EvidenceNote, in.VisitID); err != nil {
			return nil, err
		}
		if err := s.history(ctx, tx, in.PatientID, map[string]any{"action": "binding_verify", "bindingId": id, "guardianId": in.GuardianID, "guardianIdentity": identity, "relationship": in.Relationship, "visitId": in.VisitID, "inPerson": true, "evidenceNote": in.EvidenceNote}); err != nil {
			return nil, err
		}
		if in.RequestID != "" {
			if _, err := tx.ExecContext(ctx, "UPDATE child_requests SET status='verified',patient_id=? WHERE id=?", in.PatientID, in.RequestID); err != nil {
				return nil, err
			}
		}
		return one(ctx, tx, "SELECT * FROM bindings WHERE id=?", id)
	})
}
func (s *Service) revokeBinding(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Reason string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "binding.revoke", id, in, func(tx *sql.Tx) (any, error) {
		if !req(in.Reason) {
			return nil, core.E("reason_required", 400)
		}
		var revoked sql.NullString
		err := tx.QueryRowContext(r.Context(), "SELECT revoked_at FROM bindings WHERE id=?", id).Scan(&revoked)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("not_found", 404)
		}
		if err != nil {
			return nil, err
		}
		if revoked.Valid {
			return nil, core.E("conflict", 409)
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE bindings SET revoked_at=?,reason=? WHERE id=?", s.now(), in.Reason, id)
		return map[string]any{"id": id}, err
	})
}
func (s *Service) children(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	id := actor.ID
	limit, offset, err := core.ParsePage(r)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	patients, err := rows(r.Context(), s.e.DB, "SELECT p.*,"+patientNumberFields+",b.relationship FROM patients p JOIN bindings b ON b.patient_id=p.id WHERE b.guardian_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?", id, limit+1, offset)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	patientsMore := len(patients) > limit
	if patientsMore {
		patients = patients[:limit]
	}
	for _, p := range patients {
		delete(p, "identityReason")
		delete(p, "guardians")
		delete(p, "contacts")
	}
	requests := []map[string]any{}
	requestsMore := false
	if actor.ApplicationLevels == nil || actor.ApplicationLevels["guardian-children"] >= 1 {
		requests, err = rows(r.Context(), s.e.DB, "SELECT * FROM child_requests WHERE guardian_id=? ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?", id, limit+1, offset)
		requestsMore = len(requests) > limit
		if requestsMore {
			requests = requests[:limit]
		}
	}
	if err == nil {
		core.SetPageHeaders(w, limit, offset, patientsMore || requestsMore)
	}
	core.Handle(w, r, map[string]any{"patients": patients, "requests": requests, "patientsHasMore": patientsMore, "requestsHasMore": requestsMore}, err)
}
func (s *Service) childRequest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name         string `json:"name"`
		DOB          string `json:"dob"`
		Gender       string `json:"gender"`
		Relationship string `json:"relationship"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	s.command(w, r, "child.request", "children", in, func(tx *sql.Tx) (any, error) {
		patient := patientInput{Name: in.Name, DOB: in.DOB, Gender: in.Gender}
		if err := s.validatePatient(&patient, false); err != nil {
			return nil, err
		}
		if !req(in.Relationship) {
			return nil, core.E("invalid_input", 400)
		}
		var n int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM child_requests WHERE guardian_id=? AND name=? AND dob=? AND status='pending'", core.ActorFrom(r.Context()).ID, in.Name, in.DOB).Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("child_request_exists", 409)
		}
		id := core.ID()
		_, err := tx.ExecContext(r.Context(), "INSERT INTO child_requests(id,guardian_id,name,dob,gender,relationship,created_at) VALUES(?,?,?,?,?,?,?)", id, core.ActorFrom(r.Context()).ID, in.Name, in.DOB, in.Gender, in.Relationship, s.now())
		if err != nil {
			return nil, err
		}
		return one(r.Context(), tx, "SELECT * FROM child_requests WHERE id=?", id)
	})
}
func (s *Service) guardianDemographics(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Version int64  `json:"version"`
		Phone   string `json:"phone"`
		Address string `json:"address"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	id := r.PathValue("id")
	s.command(w, r, "patient.guardian_demographics", id, in, func(tx *sql.Tx) (any, error) {
		ctx := r.Context()
		if len(in.Phone) > 30 || len(in.Address) > 2000 || !validContactPhone(in.Phone) {
			return nil, core.E("invalid_input", 400)
		}
		if err := bound(ctx, tx, core.ActorFrom(ctx), id); err != nil {
			return nil, err
		}
		if err := core.Version(tx, ctx, "patients", id, in.Version); err != nil {
			return nil, err
		}
		old, err := one(ctx, tx, "SELECT phone,address FROM patients WHERE id=?", id)
		if err != nil {
			return nil, err
		}
		if err = s.history(ctx, tx, id, map[string]any{"action": "guardian_demographics", "original": old}); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE patients SET phone=?,address=?,version=version+1 WHERE id=?", in.Phone, in.Address, id); err != nil {
			return nil, err
		}
		if err := identity.RefreshPatientSearch(ctx, tx, id); err != nil {
			return nil, err
		}
		return one(ctx, tx, "SELECT p.id,p.name,p.dob,p.dob_estimated,p.gender,p.phone,p.address,p.version,"+patientNumberFields+" FROM patients p WHERE p.id=?", id)
	})
}
