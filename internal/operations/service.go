package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"strings"
	"time"
	_ "time/tzdata"
)

type Service struct {
	e                   *core.Engine
	guardianPolicyCheck func(context.Context, *sql.Tx, string) (bool, error)
	ledgerCache         dashboardLedgerCache
}

const staffPatientFamily = "(WITH RECURSIVE family(id) AS (SELECT id FROM patients WHERE id=? UNION SELECT p.id FROM patients p JOIN family f ON p.canonical_id=f.id) SELECT id FROM family)"

func New(e *core.Engine) *Service { return &Service{e: e} }

// SetGuardianPolicyCheck installs the existing auth policy reader. The reader
// receives the command transaction; no DB write or nested command is allowed.
func (s *Service) SetGuardianPolicyCheck(check func(context.Context, *sql.Tx, string) (bool, error)) {
	s.guardianPolicyCheck = check
}

func (s *Service) now() string { return core.Time(s.e.Now()) }

type queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func camel(v string) string {
	p := strings.Split(v, "_")
	for i := 1; i < len(p); i++ {
		if p[i] != "" {
			p[i] = strings.ToUpper(p[i][:1]) + p[i][1:]
		}
	}
	return strings.Join(p, "")
}
func rows(ctx context.Context, q queryer, statement string, args ...any) ([]map[string]any, error) {
	r, err := q.QueryContext(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	columns, err := r.Columns()
	if err != nil {
		return nil, err
	}
	out := []map[string]any{}
	for r.Next() {
		v := make([]any, len(columns))
		refs := make([]any, len(columns))
		for i := range v {
			refs[i] = &v[i]
		}
		if err = r.Scan(refs...); err != nil {
			return nil, err
		}
		row := map[string]any{}
		for i, col := range columns {
			if col == "clinical_finalized_at" {
				continue // Inert legacy storage metadata is not part of visit responses.
			}
			value := v[i]
			if b, ok := value.([]byte); ok {
				value = string(b)
			}
			switch col {
			case "guardians", "contacts", "requirements", "observations", "observation_history", "body":
				if str, ok := value.(string); ok {
					var parsed any
					if json.Unmarshal([]byte(str), &parsed) == nil {
						value = parsed
					}
				}
			case "temporary", "dob_estimated", "has_linked_guardians":
				if n, ok := value.(int64); ok {
					value = n != 0
				}
			}
			row[camel(col)] = value
		}
		out = append(out, row)
	}
	return out, r.Err()
}
func one(ctx context.Context, q queryer, statement string, args ...any) (map[string]any, error) {
	v, err := rows(ctx, q, statement, args...)
	if err != nil {
		return nil, err
	}
	if len(v) == 0 {
		return nil, core.E("not_found", 404)
	}
	return v[0], nil
}
func (s *Service) route(m *http.ServeMux, mw core.Middleware, method, path, permission string, h http.HandlerFunc) {
	entry := core.PermissionEntry(permission)
	if method == http.MethodGet || method == http.MethodHead {
		entry = core.ReadPermissionEntry(permission)
	}
	guardian := strings.HasPrefix(path, "guardian/")
	m.Handle(method+" /api/v1/"+path, mw(entry, func(w http.ResponseWriter, r *http.Request) {
		a := core.ActorFrom(r.Context())
		portal := "staff"
		if guardian {
			portal = "guardian"
		}
		if a.ID == "" {
			core.Fail(w, r, core.E("unauthorized", 401))
			return
		}
		if a.Portal != portal || (!guardian && !canAny(a, entry)) {
			core.Fail(w, r, core.E("forbidden", 403))
			return
		}
		h(w, r)
	}))
}
func canAny(a core.Actor, permissions string) bool {
	for _, permission := range strings.Split(permissions, "|") {
		if a.Can(permission) {
			return true
		}
	}
	return false
}
func req(v string) bool { return strings.TrimSpace(v) != "" }
func nullable(v string) any {
	if v == "" {
		return nil
	}
	return v
}
func timeValue(v string) (time.Time, error) {
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return time.Time{}, core.E("invalid_time", 400)
	}
	return t, nil
}
func bound(ctx context.Context, q queryer, a core.Actor, p string) error {
	var n int
	err := q.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.active=1", a.ID, p).Scan(&n)
	if err != nil {
		return err
	}
	if n != 1 {
		return core.E("not_found", 404)
	}
	return nil
}
func existsPatient(ctx context.Context, q queryer, id string) error {
	var value string
	err := q.QueryRowContext(ctx, "SELECT id FROM patients WHERE id=? AND canonical_id IS NULL", id).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return core.E("not_found", 404)
	}
	return err
}
func (s *Service) Register(m *http.ServeMux, mw core.Middleware) {
	s.registry(m, mw)
	s.receptionRoutes(m, mw)
	s.scheduling(m, mw)
	s.bookingRequestRoutes(m, mw)
	s.visitBookingResultRoutes(m, mw)
	s.route(m, mw, "GET", "staff/reception/followups", "appointments.manage|appointments.review", s.receptionFollowups)
	s.route(m, mw, "GET", "staff/reception/registration-policy", "appointments.manage|appointments.review|queue.manage|visits.manage|visits.intake|patients.read", s.receptionRegistrationPolicy)
	s.visits(m, mw)
	s.route(m, mw, "GET", "staff/patient-visit-history", "patients.read|clinical.read|visits.read|appointments.manage", s.patientTimeline)
	s.route(m, mw, "GET", "staff/visits/{id}/timeline", "clinical.read", s.visitEventTimeline)
	s.route(m, mw, "GET", "staff/appointments/{id}/timeline", "clinical.read", s.appointmentEventTimeline)
}

type versionInput struct {
	Version int64 `json:"version"`
}

func (s *Service) settings(ctx context.Context, q queryer) (map[string]any, error) {
	out := map[string]any{}
	items, err := rows(ctx, q, "SELECT key,value FROM settings WHERE key IN ('clinic','schedule','vitals')")
	if err != nil {
		return nil, err
	}
	for _, x := range items {
		var v any
		if json.Unmarshal([]byte(x["value"].(string)), &v) != nil {
			return nil, core.E("invalid_settings", 409)
		}
		out[x["key"].(string)] = v
	}
	return out, nil
}
