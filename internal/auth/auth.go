package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
	"github.com/misktech/praxisrx/internal/workday"
	"golang.org/x/crypto/argon2"
	"math/big"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

var Permissions = append(append(core.UpgradePermissions([]string{"patients.read", "patients.register", "patients.merge", "guardians.manage", "appointments.manage", "appointments.review", "queue.read", "queue.manage", "visits.manage", "visits.intake", "clinical.read", "clinical.write", "visits.finish", "results.capture", "records.read", "records.print", "payments.record", "refunds.request", "refunds.approve", "refunds.execute", "reports.read", "settings.manage", "users.manage", "attachments.upload", "printing.manage", "backup.manage"}), core.ReadPermissions...), core.ApplicationPermissions()...)
var SecretaryPermissions = core.UpgradeReadPermissions(core.UpgradePermissions([]string{"patients.read", "patients.register", "guardians.manage", "appointments.manage", "visits.manage", "visits.intake", "results.capture", "payments.record", "refunds.request", "attachments.upload"}))

type Options struct {
	Development    bool
	BootstrapToken string
	Origins        []string
	// ExtraOrigins returns the public internet origins trusted for writes.
	ExtraOrigins func() []string
	// PortalOrigins returns the public staff and guardian origins, "" when off.
	PortalOrigins     func() (staff, guardian string)
	BackupDirectory   string
	SecretFingerprint func(string) string
}
type Service struct {
	e        *core.Engine
	opt      Options
	mu       sync.Mutex
	attempts map[string]attempt
	accounts *accountThrottle
}
type attempt struct {
	count int
	since time.Time
}

func New(e *core.Engine, opt Options) *Service {
	if opt.SecretFingerprint == nil {
		key := []byte(randomToken())
		opt.SecretFingerprint = func(secret string) string {
			mac := hmac.New(sha256.New, key)
			mac.Write([]byte(secret))
			return hex.EncodeToString(mac.Sum(nil))
		}
	}
	// Derive the stand-in hash now, not inside the first unknown-user sign-in.
	dummyPasswordHash()
	return &Service{e: e, opt: opt, attempts: map[string]attempt{}, accounts: newAccountThrottle(func() time.Time { return e.Now() })}
}
func randomToken() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// Letters and digits that cannot be confused when read aloud or retyped.
const temporaryPasswordAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"

// MinPasswordLength is the shortest password HashPassword accepts.
const MinPasswordLength = 6

// TemporaryPasswordLength is the generated length of a temporary password; it
// matches the minimum, so a temporary password is exactly 6 characters.
const TemporaryPasswordLength = MinPasswordLength

// temporaryPassword returns a one-time password an administrator hands over.
func temporaryPassword() string {
	b := make([]byte, TemporaryPasswordLength)
	limit := big.NewInt(int64(len(temporaryPasswordAlphabet)))
	for i := range b {
		n, err := rand.Int(rand.Reader, limit)
		if err != nil {
			panic(err)
		}
		b[i] = temporaryPasswordAlphabet[n.Int64()]
	}
	return string(b)
}
func digest(token string) string { h := sha256.Sum256([]byte(token)); return hex.EncodeToString(h[:]) }
func HashPassword(password string) (string, error) {
	if utf8.RuneCountInString(password) < MinPasswordLength || len(password) > 256 {
		return "", core.E("password_strength", 400)
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	var key []byte
	withArgonSlot(func() { key = argon2.IDKey([]byte(password), salt, 2, 19456, 1, 32) })
	return "$argon2id$v=19$m=19456,t=2,p=1$" + base64.RawStdEncoding.EncodeToString(salt) + "$" + base64.RawStdEncoding.EncodeToString(key), nil
}
func VerifyPassword(encoded, password string) bool {
	if len(password) > 256 {
		return false
	}
	p := strings.Split(encoded, "$")
	if len(p) != 6 || p[1] != "argon2id" || p[2] != "v=19" || p[3] != "m=19456,t=2,p=1" {
		return false
	}
	salt, e := base64.RawStdEncoding.DecodeString(p[4])
	if e != nil || len(salt) != 16 {
		return false
	}
	want, e := base64.RawStdEncoding.DecodeString(p[5])
	if e != nil || len(want) != 32 {
		return false
	}
	var got []byte
	withArgonSlot(func() { got = argon2.IDKey([]byte(password), salt, 2, 19456, 1, 32) })
	return subtle.ConstantTimeCompare(got, want) == 1
}
func (s *Service) limited(r *http.Request) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := r.RemoteAddr
	if i := strings.LastIndex(key, ":"); i >= 0 {
		key = key[:i]
	}
	now := s.e.Now()
	a := s.attempts[key]
	if now.Sub(a.since) > time.Minute {
		a = attempt{since: now}
	}
	a.count++
	s.attempts[key] = a
	if len(s.attempts) > 10000 {
		for k, v := range s.attempts {
			if now.Sub(v.since) > time.Minute {
				delete(s.attempts, k)
			}
		}
	}
	return a.count > 20
}
func cookieName(portal string) string { return "praxis_" + portal }
func (s *Service) session(w http.ResponseWriter, a core.Actor) (string, error) {
	return s.sessionForCredential(w, a, "")
}
func (s *Service) sessionForCredential(w http.ResponseWriter, a core.Actor, expectedHash string) (string, error) {
	token, csrf := randomToken(), randomToken()
	minutes := 480
	var raw string
	var security map[string]any
	if s.e.DB.QueryRow("SELECT value FROM settings WHERE key='security'").Scan(&raw) == nil && json.Unmarshal([]byte(raw), &security) == nil {
		key := "sessionMinutes"
		if a.Portal == "guardian" {
			key = "guardianSessionMinutes"
		}
		if v, ok := security[key].(float64); ok && v >= 5 && v <= 1440 {
			minutes = int(v)
		}
	}
	if a.Restricted {
		minutes = 15
	}
	res, err := s.e.Exec(context.Background(), "INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) SELECT ?,id,?,?,? FROM users WHERE id=? AND active=1 AND (?='' OR password_hash=?)", digest(token), csrf, core.Time(s.e.Now().Add(time.Duration(minutes)*time.Minute)), core.Time(s.e.Now()), a.ID, expectedHash, expectedHash)
	if err != nil {
		return "", err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return "", err
	}
	if n != 1 {
		return "", core.E("invalid_credentials", 401)
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName(a.Portal), Value: token, Path: "/", HttpOnly: true, Secure: !s.opt.Development, SameSite: http.SameSiteStrictMode, MaxAge: minutes * 60})
	return csrf, nil
}
func (s *Service) SessionActor(r *http.Request, portal string) (core.Actor, string, error) {
	return s.authenticate(r, portal)
}

// SessionFingerprint is the one-query check that a session is still usable. It
// applies the same session, account, portal and expiry rules as authenticate,
// without resolving application access. The fingerprint changes whenever any
// session or account column authenticate reads changes.
func (s *Service) SessionFingerprint(r *http.Request, portal string) (string, bool, error) {
	c, err := r.Cookie(cookieName(portal))
	if err != nil {
		return "", false, core.E("unauthorized", 401)
	}
	var id, name, nameEn, userPortal, perms, csrf, expires, role, language, theme string
	var active, restricted int
	err = s.e.DB.QueryRowContext(r.Context(), "SELECT u.id,u.name,COALESCE(u.name_en,''),u.portal,u.permissions,u.active,u.must_change,s.csrf,s.expires_at,COALESCE(w.workspace_role,''),u.language,u.theme FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE s.token_hash=?", digest(c.Value)).Scan(&id, &name, &nameEn, &userPortal, &perms, &active, &restricted, &csrf, &expires, &role, &language, &theme)
	if err != nil || active != 1 || userPortal != portal {
		return "", false, core.E("unauthorized", 401)
	}
	expiry, e := time.Parse(time.RFC3339Nano, expires)
	if e != nil || !expiry.After(s.e.Now()) {
		return "", false, core.E("unauthorized", 401)
	}
	return core.JSON([]string{id, name, nameEn, perms, csrf, expires, role, language, theme}), restricted == 1, nil
}
func (s *Service) authenticate(r *http.Request, portal string) (core.Actor, string, error) {
	c, err := r.Cookie(cookieName(portal))
	if err != nil {
		return core.Actor{}, "", core.E("unauthorized", 401)
	}
	var a core.Actor
	var perms, csrf, expires string
	var active, restricted int
	err = s.e.DB.QueryRowContext(r.Context(), "SELECT u.id,u.name,COALESCE(u.name_en,''),u.portal,u.permissions,u.active,u.must_change,s.csrf,s.expires_at,COALESCE(w.workspace_role,''),u.language,u.theme FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE s.token_hash=?", digest(c.Value)).Scan(&a.ID, &a.Name, &a.NameEn, &a.Portal, &perms, &active, &restricted, &csrf, &expires, &a.WorkspaceRole, &a.Language, &a.Theme)
	if err != nil || active != 1 || a.Portal != portal {
		return a, "", core.E("unauthorized", 401)
	}
	expiry, e := time.Parse(time.RFC3339Nano, expires)
	if e != nil || !expiry.After(s.e.Now()) {
		return a, "", core.E("unauthorized", 401)
	}
	if json.Unmarshal([]byte(perms), &a.Permissions) != nil {
		return a, "", core.E("unauthorized", 401)
	}
	if err = core.ApplyApplicationAccess(r.Context(), s.e.DB, &a); err != nil {
		return a, "", err
	}
	if err = s.applyWorkflowMode(r.Context(), &a); err != nil {
		if e, ok := err.(*core.Error); ok && e.Code == "workflow_role_disabled" {
			return a, "", core.E("workflow_role_disabled", 401)
		}
		return a, "", err
	}
	a.Restricted = restricted == 1
	return a, csrf, nil
}

// applyWorkflowMode records the mode used to authorize the session so that
// open connections can detect a change. It uses the actor's applied access.
func (s *Service) applyWorkflowMode(ctx context.Context, a *core.Actor) error {
	if a.Portal != "staff" {
		return nil
	}
	mode, err := core.ReadWorkflowMode(ctx, s.e.DB)
	if err != nil {
		return err
	}
	if !core.WorkflowAllowsActor(mode, *a) {
		return core.E("workflow_role_disabled", 403)
	}
	a.WorkflowMode = mode
	return nil
}
func (s *Service) csrf(r *http.Request, want string) bool {
	if r.Method == "GET" || r.Method == "HEAD" {
		return true
	}
	if subtle.ConstantTimeCompare([]byte(r.Header.Get("X-CSRF-Token")), []byte(want)) != 1 {
		return false
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	for _, allowed := range s.opt.Origins {
		if sameHTTPOrigin(origin, allowed) {
			return true
		}
	}
	if s.opt.ExtraOrigins != nil {
		for _, allowed := range s.opt.ExtraOrigins() {
			if sameHTTPOrigin(origin, allowed) {
				return true
			}
		}
	}
	return s.opt.Development && (origin == "http://localhost:8080" || origin == "http://127.0.0.1:8080" || origin == "http://localhost:5173" || origin == "http://127.0.0.1:5173")
}

// Browsers canonicalize DNS host case in Origin headers. Only scheme/host case
// may differ; no extra hosts, ports, credentials or URL paths are authorized.
func sameHTTPOrigin(actual, allowed string) bool {
	parse := func(raw string) (*url.URL, bool) {
		if raw == "" || strings.TrimSpace(raw) != raw || strings.ContainsAny(raw, "?#") {
			return nil, false
		}
		u, err := url.Parse(raw)
		return u, err == nil && u.Host != "" && strings.IndexFunc(u.Host, func(r rune) bool { return r > 127 }) == -1 &&
			u.User == nil && u.Opaque == "" && u.Path == "" &&
			(u.Scheme == "http" || u.Scheme == "https")
	}
	a, ok := parse(actual)
	if !ok {
		return false
	}
	b, ok := parse(allowed)
	return ok && a.Scheme == b.Scheme && strings.EqualFold(a.Host, b.Host)
}
func (s *Service) Middleware(permission string, h http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		portal := "staff"
		if strings.HasPrefix(r.URL.Path, "/api/v1/guardian/") {
			portal = "guardian"
		}
		a, csrf, err := s.authenticate(r, portal)
		if err == nil && !s.csrf(r, csrf) {
			err = core.E("csrf_failed", 403)
		}
		if err == nil && a.Restricted {
			err = core.E("password_change_required", 403)
		}
		if err == nil && portal == "staff" {
			a, err = requestApplicationActor(a, r)
		}
		if err == nil && portal == "guardian" {
			err = core.RequireGuardianFeature(a, r.Method+" "+r.URL.Path)
		}
		if err == nil && portal == "guardian" && !guardianPolicyExempt(r) {
			var acknowledged bool
			acknowledged, err = s.GuardianPoliciesAcknowledged(r.Context(), a.ID)
			if err == nil && !acknowledged {
				err = core.E("policy_acknowledgement_required", 403)
			}
		}
		if err == nil && portal == "staff" {
			if a.ApplicationLevels != nil && r.Method == http.MethodPost && r.URL.Path == "/api/v1/staff/backups/export" {
				err = core.RequireApplicationLevel(a, "backup-export", 1)
			} else {
				err = core.E("forbidden", 403)
				entry := core.PermissionEntry(permission)
				if permission == "" {
					err = nil
				}
				if r.Method == http.MethodGet || r.Method == http.MethodHead {
					entry = core.ReadPermissionEntry(permission)
				}
				for _, p := range strings.Split(entry, "|") {
					if p != "" && a.Can(p) {
						err = nil
						break
					}
				}
			}
		}
		if err == nil && !managedReadAllowed(a, r) {
			err = core.E("forbidden", 403)
		}
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		ctx := core.WithActor(r.Context(), a)
		if portal == "guardian" {
			ctx = core.WithGuardianRoute(ctx, r.Method+" "+r.URL.Path)
		}
		cookie, _ := r.Cookie(cookieName(portal))
		ctx = core.WithCommandAuthorization(ctx, s.commandAuthority(ctx, a, digest(cookie.Value), portal == "guardian" && !guardianPolicyExempt(r)))
		if resource, sensitive := sensitiveReadResource(r); sensitive {
			if err := s.e.AuditAccess(ctx, a, nil, nil, "data.read", resource); err != nil {
				core.Fail(w, r, err)
				return
			}
		}
		h(w, r.WithContext(ctx))
	})
}
func (s *Service) Register(m *http.ServeMux) {
	m.HandleFunc("GET /api/v1/setup", s.setupStatus)
	m.HandleFunc("POST /api/v1/setup", s.setup)
	m.HandleFunc("GET /api/v1/public/clinic", s.publicClinic)
	m.HandleFunc("GET /api/v1/public/policies", s.publicPolicies)
	for _, portal := range []string{"staff", "guardian"} {
		p := portal
		m.HandleFunc("POST /api/v1/"+p+"/auth/login", func(w http.ResponseWriter, r *http.Request) { s.login(w, r, p) })
		m.HandleFunc("GET /api/v1/"+p+"/auth/me", func(w http.ResponseWriter, r *http.Request) {
			a, csrf, err := s.authenticate(r, p)
			if err != nil {
				core.Fail(w, r, err)
				return
			}
			s.replySession(w, r, a, csrf, nil)
		})
		m.HandleFunc("POST /api/v1/"+p+"/auth/logout", func(w http.ResponseWriter, r *http.Request) { s.logout(w, r, p) })
		m.HandleFunc("POST /api/v1/"+p+"/auth/change-password", func(w http.ResponseWriter, r *http.Request) { s.changePassword(w, r, p) })
	}
	m.HandleFunc("POST /api/v1/guardian/auth/register", s.registerGuardian)
	m.HandleFunc("POST /api/v1/guardian/auth/register/check", s.checkGuardianRegistration)
	m.Handle("POST /api/v1/guardian/auth/link-code", s.Middleware("", s.issueGuardianLinkCode))
	m.HandleFunc("GET /api/v1/staff/auth/profile", s.staffAccountProfile)
	m.HandleFunc("PUT /api/v1/staff/auth/profile", s.staffAccountProfile)
	m.Handle("PUT /api/v1/staff/auth/profile/avatar", s.Middleware("", s.saveAccountAvatar))
	m.Handle("PUT /api/v1/staff/auth/profile/preferences", s.Middleware("", s.saveAccountPreferences))
	m.Handle("GET /api/v1/staff/users", s.Middleware("users.manage", s.users))
	m.Handle("POST /api/v1/staff/users", s.Middleware("users.manage", s.createUser))
	m.Handle("POST /api/v1/staff/guardian-accounts", s.Middleware("guardians.manage", s.createGuardianAccount))
	m.Handle("POST /api/v1/staff/users/{id}/temporary-password", s.Middleware("users.manage", s.reissueTemporaryPassword))
	m.Handle("POST /api/v1/staff/guardians/{id}/temporary-password", s.Middleware("guardians.manage", s.reissueGuardianPassword))
	m.Handle("POST /api/v1/staff/guardians/{id}/active", s.Middleware("guardians.delete|guardians.manage", s.setGuardianActive))
	m.Handle("POST /api/v1/staff/users/{id}/access", s.Middleware("users.manage", s.access))
	m.Handle("GET /api/v1/staff/permissions", s.Middleware("users.manage", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, activePermissions()) }))
	m.Handle("GET /api/v1/staff/settings", s.Middleware("settings.manage", s.settings))
	m.Handle("GET /api/v1/staff/workflow-mode", s.Middleware("settings.manage", s.workflowMode))
	m.Handle("PUT /api/v1/staff/workflow-mode", s.Middleware("settings.manage", s.saveWorkflowMode))
	m.Handle("GET /api/v1/staff/growth-standards", s.Middleware("clinical.read|clinical.write|clinical.create|settings.manage", s.growthStandards))
	m.Handle("GET /api/v1/staff/registration-sources", s.Middleware("patients.read|appointments.manage|visits.manage|queue.read|queue.manage|visits.intake|clinical.read|reports.read|settings.manage", s.registrationSources))
	m.Handle("GET /api/v1/staff/payment-methods", s.Middleware("patients.read|appointments.read|appointments.create|appointments.manage|visits.read|visits.create|visits.manage|queue.read|queue.manage|visits.intake.read|visits.intake|refunds.read|reports.read|settings.read|settings.manage", s.paymentMethods))
	m.Handle("PUT /api/v1/staff/settings/{key}", s.Middleware("settings.manage", s.saveSetting))
	m.Handle("GET /api/v1/staff/policies", s.Middleware("settings.manage", s.policies))
	m.Handle("POST /api/v1/staff/policies", s.Middleware("settings.manage", s.savePolicy))
	m.Handle("PUT /api/v1/staff/policies/footer", s.Middleware("settings.manage", s.savePolicyFooter))
	m.Handle("PUT /api/v1/staff/policies/requirement", s.Middleware("settings.manage", s.savePolicyRequirement))
	m.Handle("GET /api/v1/guardian/profile", s.Middleware("", s.profile))
	m.Handle("PUT /api/v1/guardian/profile", s.Middleware("", s.updateProfile))
	m.Handle("PUT /api/v1/guardian/profile/avatar", s.Middleware("", s.saveAccountAvatar))
	m.Handle("PUT /api/v1/guardian/profile/preferences", s.Middleware("", s.saveAccountPreferences))
	m.Handle("GET /api/v1/guardian/policies", s.Middleware("", s.guardianPolicies))
	m.Handle("POST /api/v1/guardian/policies/acknowledge", s.Middleware("", s.acknowledgePolicies))
	s.registerManagedAccess(m)
}
func (s *Service) setupStatus(w http.ResponseWriter, r *http.Request) {
	var n int
	s.e.DB.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM users WHERE portal='staff'").Scan(&n)
	core.Reply(w, 200, map[string]any{"required": n == 0, "development": s.opt.Development})
}
func (s *Service) setup(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Token      string          `json:"token"`
		Username   string          `json:"username"`
		Password   string          `json:"password"`
		DoctorName string          `json:"doctorName"`
		Phone      string          `json:"phone"`
		Email      string          `json:"email"`
		Clinic     config.Clinic   `json:"clinic"`
		Schedule   config.Schedule `json:"schedule"`
		Vitals     json.RawMessage `json:"vitals,omitempty"`
		// The clinic's workflow; an omitted mode keeps separate workspaces.
		WorkflowMode string `json:"workflowMode,omitempty"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !s.opt.Development && (s.opt.BootstrapToken == "" || subtle.ConstantTimeCompare([]byte(b.Token), []byte(s.opt.BootstrapToken)) != 1) {
		core.Fail(w, r, core.E("forbidden", 403))
		return
	}
	b.Phone = strings.TrimSpace(b.Phone)
	b.Email = strings.TrimSpace(b.Email)
	if (b.Phone != "" && !validPhone(b.Phone)) || (b.Email != "" && !validEmail(b.Email)) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	b.Clinic.NormalizeEmails()
	if b.Schedule.Workday == nil {
		b.Schedule.Workday = &workday.Definition{ClosesAt: "06:00", ClosesNextDay: true}
	}
	if b.Clinic.Validate() != nil || strings.TrimSpace(b.Clinic.AddressEn) == "" || b.Schedule.Validate() != nil || strings.TrimSpace(b.DoctorName) == "" || !validUsername(b.Username) || (len(b.Vitals) > 0 && !validateSetting("vitals", b.Vitals)) {
		core.Fail(w, r, core.E("configuration_required", 400))
		return
	}
	if b.WorkflowMode == "" {
		b.WorkflowMode = core.WorkflowSeparate
	}
	if !core.ValidWorkflowMode(b.WorkflowMode) {
		core.Fail(w, r, core.E("configuration_required", 400))
		return
	}
	if len(b.Clinic.Phones) > 0 {
		b.Clinic.Phone = strings.TrimSpace(b.Clinic.Phones[0].Number)
	}
	hash, err := HashPassword(b.Password)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.Actor{ID: core.ID(), Name: strings.TrimSpace(b.DoctorName), NameEn: strings.TrimSpace(b.Clinic.PhysicianNameEn), Portal: "staff", WorkspaceRole: "admin", Permissions: append([]string{}, Permissions...)}
	_, err = s.e.Command(r.Context(), a, core.Key(r), "clinic.setup", "", map[string]any{"username": b.Username, "phone": b.Phone, "email": b.Email, "clinic": b.Clinic, "schedule": b.Schedule}, func(tx *sql.Tx) (any, error) {
		var n int
		if err := tx.QueryRow("SELECT COUNT(*) FROM users WHERE portal='staff'").Scan(&n); err != nil {
			return nil, err
		}
		if n > 0 {
			return nil, core.E("setup_completed", 409)
		}
		if b.Clinic.Logo != "" {
			if err := tx.QueryRow("SELECT COUNT(*) FROM public_assets WHERE id=? AND kind='logo'", strings.TrimPrefix(b.Clinic.Logo, "/api/v1/public/branding/")).Scan(&n); err != nil {
				return nil, err
			}
			if n != 1 {
				return nil, core.E("configuration_required", 400)
			}
		}
		if _, err := tx.Exec("INSERT INTO users(id,portal,username,name,name_en,phone,email,password_hash,permissions,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", a.ID, a.Portal, strings.ToLower(b.Username), a.Name, a.NameEn, b.Phone, b.Email, hash, core.JSON(a.Permissions), core.Time(s.e.Now())); err != nil {
			return nil, err
		}
		if err := saveWorkspaceRole(tx, a.ID, a.WorkspaceRole); err != nil {
			return nil, err
		}
		defaults := map[string]any{"clinic": b.Clinic, "schedule": b.Schedule, "vitals": measurements.DefaultSettings(), "security": map[string]any{}, "backup": map[string]any{"intervalMinutes": 15, "cloudR2Enabled": false}}
		clinicWithIDs, clinicErr := config.ClinicCollectionIDs(json.RawMessage(core.JSON(b.Clinic)))
		if clinicErr != nil {
			return nil, core.E("invalid_configuration", 400)
		}
		defaults["clinic"] = clinicWithIDs
		if len(b.Vitals) > 0 {
			defaults["vitals"] = b.Vitals
		}
		systemVitals, catalogErr := measurements.EnsureSystemDefinitions(json.RawMessage(core.JSON(defaults["vitals"])))
		if catalogErr != nil {
			return nil, core.E("invalid_configuration", 400)
		}
		defaults["vitals"] = systemVitals
		defaults["security"] = map[string]any{"sessionMinutes": 480, "guardianSessionMinutes": 480, "guardianPortalEnabled": false}
		defaults["backup"] = map[string]any{"intervalMinutes": 15, "directory": s.opt.BackupDirectory, "r2Enabled": false}
		defaults["workflow"] = core.WorkflowSetting{Mode: b.WorkflowMode}
		for key, value := range defaults {
			if _, err := tx.Exec("INSERT INTO settings(key,value,updated_at) VALUES(?,?,?)", key, core.JSON(value), core.Time(s.e.Now())); err != nil {
				return nil, err
			}
		}
		return a, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	csrf, err := s.session(w, a)
	s.replySession(w, r, a, csrf, err)
}
func validUsername(v string) bool {
	return regexp.MustCompile(`^[A-Za-z0-9_.@+-]{3,100}$`).MatchString(v)
}
func validPhone(v string) bool {
	return regexp.MustCompile(`^\+?[0-9]{8,15}$`).MatchString(strings.ReplaceAll(v, " ", ""))
}
func validEmail(v string) bool {
	address, err := mail.ParseAddress(v)
	return err == nil && len(v) <= 254 && address.Name == "" && address.Address == v && strings.IndexFunc(v, func(r rune) bool { return r > 127 || unicode.IsSpace(r) || unicode.IsControl(r) }) < 0
}
func (s *Service) login(w http.ResponseWriter, r *http.Request, portal string) {
	if s.limited(r) {
		core.Fail(w, r, core.E("rate_limited", 429))
		return
	}
	var b struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	var a core.Actor
	var hash, perms string
	var active, temp int
	var expires sql.NullString
	key := throttleKey(r.Context(), portal, b.Username)
	if s.accountThrottled(w, r, key) {
		return
	}
	err := s.e.DB.QueryRowContext(r.Context(), "SELECT u.id,u.name,COALESCE(u.name_en,''),u.portal,u.password_hash,u.permissions,u.active,u.must_change,u.temp_expires,COALESCE(w.workspace_role,''),u.language,u.theme FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.portal=? AND u.username=?", portal, strings.ToLower(strings.TrimSpace(b.Username))).Scan(&a.ID, &a.Name, &a.NameEn, &a.Portal, &hash, &perms, &active, &temp, &expires, &a.WorkspaceRole, &a.Language, &a.Theme)
	// Every outcome costs one derivation: a missing account is checked against
	// a stand-in hash, and an inactive one against its own, before refusing.
	verified := hash
	if err != nil {
		verified = dummyPasswordHash()
	}
	matched := VerifyPassword(verified, b.Password)
	if err != nil || active != 1 || !matched {
		s.accounts.failure(key)
		core.Fail(w, r, core.E("invalid_credentials", 401))
		return
	}
	s.accounts.success(key)
	json.Unmarshal([]byte(perms), &a.Permissions)
	if err := core.ApplyApplicationAccess(r.Context(), s.e.DB, &a); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err := s.applyWorkflowMode(r.Context(), &a); err != nil {
		core.Fail(w, r, err)
		return
	}
	a.Restricted = temp == 1
	if temp == 1 {
		end, err := time.Parse(time.RFC3339Nano, expires.String)
		if err != nil || !end.After(s.e.Now()) {
			core.Fail(w, r, core.E("credentials_expired", 401))
			return
		}
		replacement, _ := HashPassword(randomToken())
		res, err := s.e.Exec(r.Context(), "UPDATE users SET password_hash=?,temp_expires=NULL WHERE id=? AND password_hash=? AND temp_expires IS NOT NULL", replacement, a.ID, hash)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			core.Fail(w, r, core.E("invalid_credentials", 401))
			return
		}
		hash = replacement
	}
	csrf, err := s.sessionForCredential(w, a, hash)
	s.replySession(w, r, a, csrf, err)
}
// accountThrottled refuses an attempt while the account is backing off; the
// password is not checked, so a correct guess during back-off reveals nothing.
func (s *Service) accountThrottled(w http.ResponseWriter, r *http.Request, key string) bool {
	wait := s.accounts.wait(key)
	if wait <= 0 {
		return false
	}
	w.Header().Set("Retry-After", strconv.Itoa(int((wait+time.Second-1)/time.Second)))
	core.Fail(w, r, core.E("rate_limited", 429))
	return true
}

// passwordKey throttles password re-checks for a signed-in account by its id.
func passwordKey(r *http.Request, a core.Actor) string {
	return throttleKey(r.Context(), a.Portal, "id:"+a.ID)
}
func (s *Service) logout(w http.ResponseWriter, r *http.Request, p string) {
	_, csrf, err := s.authenticate(r, p)
	if err != nil || !s.csrf(r, csrf) {
		core.Fail(w, r, core.E("unauthorized", 401))
		return
	}
	c, _ := r.Cookie(cookieName(p))
	if _, err = s.e.Exec(r.Context(), "DELETE FROM sessions WHERE token_hash=?", digest(c.Value)); err != nil {
		core.Fail(w, r, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName(p), Value: "", Path: "/", HttpOnly: true, Secure: !s.opt.Development, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	core.Reply(w, 200, map[string]bool{"loggedOut": true})
}

// ConfirmPassword re-checks the signed-in user's password for sensitive
// commands and shares the sign-in throttle.
func (s *Service) ConfirmPassword(r *http.Request, a core.Actor, password string) error {
	if s.limited(r) {
		return core.E("rate_limited", 429)
	}
	if a.Restricted {
		return core.E("forbidden", 403)
	}
	key := passwordKey(r, a)
	if s.accounts.wait(key) > 0 {
		return core.E("rate_limited", 429)
	}
	var hash string
	if err := s.e.DB.QueryRowContext(r.Context(), "SELECT password_hash FROM users WHERE id=?", a.ID).Scan(&hash); err != nil || !VerifyPassword(hash, password) {
		s.accounts.failure(key)
		return core.E("invalid_credentials", 401)
	}
	s.accounts.success(key)
	return nil
}
func (s *Service) changePassword(w http.ResponseWriter, r *http.Request, p string) {
	a, csrf, err := s.authenticate(r, p)
	if err != nil || !s.csrf(r, csrf) {
		core.Fail(w, r, core.E("unauthorized", 401))
		return
	}
	var b struct {
		CurrentPassword string `json:"currentPassword"`
		Password        string `json:"password"`
	}
	if err = core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	var oldHash string
	if err := s.e.DB.QueryRowContext(r.Context(), "SELECT password_hash FROM users WHERE id=?", a.ID).Scan(&oldHash); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !a.Restricted {
		key := passwordKey(r, a)
		if s.accountThrottled(w, r, key) {
			return
		}
		if !VerifyPassword(oldHash, b.CurrentPassword) {
			s.accounts.failure(key)
			core.Fail(w, r, core.E("invalid_credentials", 401))
			return
		}
		s.accounts.success(key)
	}
	hash, err := HashPassword(b.Password)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	sessionHash := oldHash
	currentSession, _ := r.Cookie(cookieName(p))
	_, err = s.e.Command(r.Context(), a, core.Key(r), "password.change", a.ID, map[string]any{"passwordFingerprint": s.opt.SecretFingerprint(b.Password)}, func(tx *sql.Tx) (any, error) {
		var sessionExpiry string
		if err := tx.QueryRow("SELECT expires_at FROM sessions WHERE token_hash=? AND user_id=?", digest(currentSession.Value), a.ID).Scan(&sessionExpiry); errors.Is(err, sql.ErrNoRows) {
			return nil, core.E("credentials_changed", 409)
		} else if err != nil {
			return nil, err
		}
		expires, err := time.Parse(time.RFC3339Nano, sessionExpiry)
		if err != nil || !expires.After(s.e.Now()) {
			return nil, core.E("credentials_changed", 409)
		}
		res, err := tx.Exec("UPDATE users SET password_hash=?,must_change=0,temp_expires=NULL WHERE id=? AND password_hash=?", hash, a.ID, oldHash)
		if err != nil {
			return nil, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return nil, err
		}
		if n != 1 {
			return nil, core.E("credentials_changed", 409)
		}
		_, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", a.ID)
		sessionHash = hash
		return map[string]bool{"changed": true}, err
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	a.Restricted = false
	csrf, err = s.sessionForCredential(w, a, sessionHash)
	s.replySession(w, r, a, csrf, err)
}
func (s *Service) registerGuardian(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		core.Fail(w, r, core.E("rate_limited", 429))
		return
	}
	var b struct {
		Name      string   `json:"name"`
		Username  string   `json:"username"`
		Password  string   `json:"password"`
		Phone     string   `json:"phone"`
		Identity  string   `json:"identity"`
		Address   string   `json:"address"`
		PolicyIDs []string `json:"policyIds"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	b.Name, b.Username, b.Phone = strings.TrimSpace(b.Name), strings.TrimSpace(b.Username), strings.TrimSpace(b.Phone)
	b.Identity, b.Address = strings.TrimSpace(b.Identity), strings.TrimSpace(b.Address)
	for _, field := range []struct {
		name  string
		valid bool
	}{
		{"username", validUsername(b.Username)},
		{"name", b.Name != "" && validGuardianFieldLength(b.Name, guardianNameLimit)},
		{"phone", len(b.Phone) <= guardianPhoneLimit && validPhone(b.Phone)},
		{"identity", validGuardianIdentityClaim(b.Identity)},
		{"address", b.Address != "" && validGuardianFieldLength(b.Address, guardianAddressLimit)},
	} {
		if !field.valid {
			core.Fail(w, r, guardianFieldError(field.name))
			return
		}
	}
	hash, err := HashPassword(b.Password)
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	a := core.Actor{ID: core.ID(), Name: b.Name, Portal: "guardian", Permissions: []string{}}
	_, err = s.e.Command(r.Context(), a, core.Key(r), "guardian.register", a.ID, map[string]any{"username": b.Username, "phone": b.Phone, "policyIds": b.PolicyIDs}, func(tx *sql.Tx) (any, error) {
		if err := validateCurrentPolicySelection(r.Context(), tx, b.PolicyIDs); err != nil {
			return nil, err
		}
		var pending int
		if err := tx.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM guardian_pending_registrations p JOIN users u ON u.id=p.guardian_id WHERE u.active=1`).Scan(&pending); err != nil {
			return nil, err
		}
		if pending >= maxPendingGuardianRegistrations {
			return nil, core.E("guardian_registration_capacity", http.StatusTooManyRequests)
		}
		if taken, err := guardianUsernameTaken(r.Context(), tx, b.Username); err != nil {
			return nil, err
		} else if taken {
			return nil, errGuardianUsernameUnavailable()
		}
		if _, err := tx.Exec("INSERT INTO users(id,portal,username,name,phone,address,identity,password_hash,permissions,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)", a.ID, a.Portal, strings.ToLower(b.Username), b.Name, b.Phone, b.Address, b.Identity, hash, "[]", core.Time(s.e.Now())); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(r.Context(), "INSERT INTO guardian_pending_registrations(guardian_id) VALUES(?)", a.ID); err != nil {
			return nil, err
		}
		for _, id := range b.PolicyIDs {
			if _, err := tx.Exec("INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES(?,?,?)", a.ID, id, core.Time(s.e.Now())); err != nil {
				return nil, err
			}
		}
		return map[string]bool{"registered": true}, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	csrf, err := s.session(w, a)
	s.replySession(w, r, a, csrf, err)
}
func (s *Service) publicClinic(w http.ResponseWriter, r *http.Request) {
	var raw string
	err := s.e.DB.QueryRowContext(r.Context(), "SELECT value FROM settings WHERE key='clinic'").Scan(&raw)
	var clinic any
	json.Unmarshal([]byte(raw), &clinic)
	var schedule config.Schedule
	s.e.DB.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&raw)
	json.Unmarshal([]byte(raw), &schedule)
	types := []config.VisitType{}
	for _, v := range schedule.VisitTypes {
		if v.Enabled {
			types = append(types, v)
		}
	}
	result := map[string]any{"configured": err == nil, "clinic": clinic, "visitTypes": types, "policies": s.policyList(r.Context(), true)}
	enabled, portalErr := core.GuardianPortalEnabled(r.Context(), s.e.DB)
	if portalErr != nil {
		core.Fail(w, r, portalErr)
		return
	}
	result["guardianPortalEnabled"] = enabled
	messaging, messagingErr := core.ReadGuardianMessaging(r.Context(), s.e.DB)
	if messagingErr != nil {
		core.Fail(w, r, messagingErr)
		return
	}
	result["guardianMessagesEnabled"] = messaging.Mode != core.GuardianMessagingDisabled
	if schedule.Validate() == nil {
		result["schedule"] = map[string]any{"opens": schedule.Opens, "closes": schedule.Closes, "days": schedule.Days, "weeklyHours": schedule.WeeklyHours}
	}
	if s.opt.PortalOrigins != nil {
		staffOrigin, guardianOrigin := s.opt.PortalOrigins()
		if staffOrigin != "" {
			result["staffOrigin"] = staffOrigin
		}
		if guardianOrigin != "" {
			result["guardianOrigin"] = guardianOrigin
		}
	}
	core.Reply(w, 200, result)
}
func (s *Service) policyList(ctx context.Context, published bool) []any {
	// Footer visibility belongs to a kind and language, not to one version, so a
	// newly published version keeps the clinic's choice. It never affects consent.
	// Sign-up acceptance belongs to the kind: consent is counted per kind in any
	// language, so both translations share one choice.
	q := "SELECT p.id,p.kind,p.language,p.title,p.content,p.version,p.published,p.created_at,COALESCE(f.visible,1),COALESCE(req.required,1) FROM policies p LEFT JOIN policy_footer f ON f.kind=p.kind AND f.language=p.language LEFT JOIN policy_requirements req ON req.kind=p.kind"
	if published {
		q += " WHERE p.published=1"
	}
	q += " ORDER BY p.kind,p.language,p.version DESC"
	rows, err := s.e.DB.QueryContext(ctx, q)
	if err != nil {
		return []any{}
	}
	defer rows.Close()
	out := []any{}
	seen := map[string]bool{}
	for rows.Next() {
		var id, kind, lang, title, content, created string
		var version, pub, footer, required int
		if rows.Scan(&id, &kind, &lang, &title, &content, &version, &pub, &created, &footer, &required) != nil {
			continue
		}
		key := kind + lang
		if published && seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, map[string]any{"id": id, "kind": kind, "language": lang, "title": title, "content": content, "version": version, "published": pub == 1, "footer": footer == 1, "required": required == 1, "createdAt": created})
	}
	return out
}
func (s *Service) savePolicyFooter(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Kind     string `json:"kind"`
		Language string `json:"language"`
		Visible  *bool  `json:"visible"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if (b.Kind != "terms" && b.Kind != "privacy" && b.Kind != "refund") || (b.Language != "ar" && b.Language != "en") || b.Visible == nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	a := core.ActorFrom(r.Context())
	res, err := s.e.Command(r.Context(), a, core.Key(r), "policy.footer", b.Kind, b, func(tx *sql.Tx) (any, error) {
		// Only a published policy appears in the footer, so only its visibility
		// can be chosen; drafts and absent translations stay out of the choice.
		var published int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM policies WHERE kind=? AND language=? AND published=1", b.Kind, b.Language).Scan(&published); err != nil {
			return nil, err
		}
		if published == 0 {
			return nil, core.E("invalid_input", 400)
		}
		if _, err := tx.ExecContext(r.Context(), "INSERT INTO policy_footer(kind,language,visible,updated_at) VALUES(?,?,?,?) ON CONFLICT(kind,language) DO UPDATE SET visible=excluded.visible,updated_at=excluded.updated_at", b.Kind, b.Language, *b.Visible, core.Time(s.e.Now())); err != nil {
			return nil, err
		}
		return map[string]any{"kind": b.Kind, "language": b.Language, "visible": *b.Visible}, nil
	})
	core.Handle(w, r, res, err)
}
func (s *Service) savePolicyRequirement(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Kind     string `json:"kind"`
		Required *bool  `json:"required"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if (b.Kind != "terms" && b.Kind != "privacy" && b.Kind != "refund") || b.Required == nil {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	a := core.ActorFrom(r.Context())
	res, err := s.e.Command(r.Context(), a, core.Key(r), "policy.requirement", b.Kind, b, func(tx *sql.Tx) (any, error) {
		// Only a published policy can be shown at sign-up, so only its
		// requirement can be chosen; an unpublished kind stays required.
		var published int
		if err := tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM policies WHERE kind=? AND published=1", b.Kind).Scan(&published); err != nil {
			return nil, err
		}
		if published == 0 {
			return nil, core.E("invalid_input", 400)
		}
		if _, err := tx.ExecContext(r.Context(), "INSERT INTO policy_requirements(kind,required,updated_at) VALUES(?,?,?) ON CONFLICT(kind) DO UPDATE SET required=excluded.required,updated_at=excluded.updated_at", b.Kind, *b.Required, core.Time(s.e.Now())); err != nil {
			return nil, err
		}
		return map[string]any{"kind": b.Kind, "required": *b.Required}, nil
	})
	core.Handle(w, r, res, err)
}
func (s *Service) publicPolicies(w http.ResponseWriter, r *http.Request) {
	core.Reply(w, 200, s.policyList(r.Context(), true))
}
func (s *Service) policies(w http.ResponseWriter, r *http.Request) {
	core.Reply(w, 200, s.policyList(r.Context(), false))
}
func (s *Service) savePolicy(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Kind      string `json:"kind"`
		Language  string `json:"language"`
		Title     string `json:"title"`
		Content   string `json:"content"`
		Published bool   `json:"published"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if (b.Kind != "terms" && b.Kind != "privacy" && b.Kind != "refund") || (b.Language != "ar" && b.Language != "en") || strings.TrimSpace(b.Title) == "" || strings.TrimSpace(b.Content) == "" || len(b.Content) > 200000 {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	a := core.ActorFrom(r.Context())
	res, err := s.e.Command(r.Context(), a, core.Key(r), "policy.version", "", b, func(tx *sql.Tx) (any, error) {
		var version int
		tx.QueryRow("SELECT COALESCE(MAX(version),0)+1 FROM policies WHERE kind=? AND language=?", b.Kind, b.Language).Scan(&version)
		id := core.ID()
		_, err := tx.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,?,?,?,?,?,?)", id, b.Kind, b.Language, b.Title, b.Content, version, b.Published, core.Time(s.e.Now()))
		return map[string]any{"id": id, "version": version}, err
	})
	core.Handle(w, r, res, err)
}
func (s *Service) settings(w http.ResponseWriter, r *http.Request) {
	if err := s.e.SyncWorkday(r.Context()); err != nil {
		core.Fail(w, r, err)
		return
	}
	rows, err := s.e.DB.QueryContext(r.Context(), "SELECT key,value,version FROM settings WHERE key NOT IN ('r2','tls.caBlobKey','paymentChannels','refundPolicy','stock')")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	result := map[string]any{}
	versions := map[string]int64{}
	vitalsExists := false
	for rows.Next() {
		var key, raw string
		var version int64
		rows.Scan(&key, &raw, &version)
		if key == "vitals" {
			vitalsExists = true
		}
		if key == "clinic" {
			normalized, normalizeErr := config.ClinicCollectionIDs(json.RawMessage(raw))
			if normalizeErr != nil {
				core.Fail(w, r, core.E("invalid_configuration", 409))
				return
			}
			raw = string(normalized)
		}
		if key == "growthStandards" {
			value, parseErr := config.ParseGrowthStandards(json.RawMessage(raw))
			if parseErr != nil {
				core.Fail(w, r, core.E("invalid_configuration", 409))
				return
			}
			raw = core.JSON(value)
		}
		var v any
		json.Unmarshal([]byte(raw), &v)
		if projected, allowed := scopedSetting(core.ActorFrom(r.Context()), key, v); allowed {
			result[key] = projected
			versions[key] = version
		}
	}
	if !vitalsExists {
		if projected, allowed := scopedSetting(core.ActorFrom(r.Context()), "vitals", core.DecodeJSON([]byte(core.JSON(measurements.DefaultSettings())))); allowed {
			result["vitals"] = projected
			versions["vitals"] = 0
		}
	}
	result["_versions"] = versions
	currentWorkday, err := core.ReadWorkday(r.Context(), s.e.DB, s.e.Now())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if currentWorkday != nil && (core.ActorFrom(r.Context()).ApplicationLevels == nil || core.ApplicationLevel(core.ActorFrom(r.Context()), "hours") >= 1) {
		result["_workday"] = currentWorkday
	}
	core.Reply(w, 200, result)
}
func (s *Service) saveSetting(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Version int64           `json:"version"`
		Value   json.RawMessage `json:"value"`
		Section string          `json:"section,omitempty"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	key := r.PathValue("key")
	a := core.ActorFrom(r.Context())
	if a.ApplicationLevels != nil && b.Section == "" && (key == "schedule" || key == "clinicalMasterData" || key == "security") {
		r = r.WithContext(core.WithCommandPayloadIdentity(r.Context(), "settings.update", b))
	}
	if b.Section == "" {
		value, err := s.mergeManagedSetting(r, a, key, b.Value)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
		b.Value = value
	}
	var patch map[string]json.RawMessage
	valid := false
	if b.Section != "" {
		if key == "clinic" {
			patch, valid = clinicSectionPatch(b.Section, b.Value)
		}
	} else {
		valid = validateSetting(key, b.Value)
	}
	if !valid {
		core.Fail(w, r, core.E("invalid_configuration", 400))
		return
	}
	if key == "clinic" && b.Section == "" {
		var clinic config.Clinic
		json.Unmarshal(b.Value, &clinic)
		if len(clinic.Phones) > 0 {
			clinic.Phone = strings.TrimSpace(clinic.Phones[0].Number)
		}
		if len(clinic.Phones) > 0 || clinic.Emails != nil {
			clinic.NormalizeEmails()
			b.Value = json.RawMessage(core.JSON(clinic))
		}
	}
	if key == "backup" {
		var value struct {
			Directory string `json:"directory"`
		}
		if json.Unmarshal(b.Value, &value) != nil || value.Directory != s.opt.BackupDirectory {
			core.Fail(w, r, core.E("backup_directory_read_only", 400))
			return
		}
	}
	var affectedApplications []string
	ctx := core.WithPermissionResolver(r.Context(), func(tx *sql.Tx) (core.PermissionRequirements, error) {
		var previous string
		var version int64
		err := tx.QueryRowContext(r.Context(), "SELECT value,version FROM settings WHERE key=?", key).Scan(&previous, &version)
		settingExists := err == nil
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if version != b.Version {
			return nil, core.E("conflict", 409)
		}
		value := b.Value
		if patch != nil {
			value, err = mergeClinicSection(previous, patch)
			if err != nil {
				return nil, err
			}
		}
		if key == "clinic" {
			oldCanonical, nextCanonical, normalizeErr := config.NormalizeClinicCollectionUpdate(json.RawMessage(previous), value)
			if normalizeErr != nil {
				return nil, core.E("invalid_configuration", 400)
			}
			previous = string(oldCanonical)
			value = nextCanonical
		}
		if key == "vitals" {
			if previous != "" {
				canonical, canonicalErr := measurements.NormalizeUpdate(json.RawMessage(previous), json.RawMessage(previous))
				if canonicalErr != nil {
					return nil, core.E("invalid_configuration", 400)
				}
				previous = string(canonical)
			}
			value, err = measurements.NormalizeUpdate(json.RawMessage(previous), value)
			if err != nil {
				return nil, core.E("invalid_configuration", 400)
			}
		}
		if key == "growthStandards" {
			if settingExists {
				canonical, parseErr := config.ParseGrowthStandards(json.RawMessage(previous))
				if parseErr != nil {
					return nil, core.E("invalid_configuration", 409)
				}
				previous = core.JSON(canonical)
			}
			canonical, parseErr := config.ParseGrowthStandards(value)
			if parseErr != nil {
				return nil, core.E("invalid_configuration", 400)
			}
			value = json.RawMessage(core.JSON(canonical))
		}
		if key == "paymentMethods" {
			if settingExists {
				canonical, parseErr := config.ParsePaymentMethods(json.RawMessage(previous))
				if parseErr != nil {
					return nil, core.E("invalid_configuration", 409)
				}
				previous = core.JSON(canonical)
			}
			canonical, parseErr := config.ParsePaymentMethods(value)
			if parseErr != nil {
				return nil, core.E("invalid_configuration", 400)
			}
			value = json.RawMessage(core.JSON(canonical))
		}
		b.Value = value
		patch = nil
		affectedApplications = core.SettingsApplications(key, core.DecodeJSON([]byte(previous)), core.DecodeJSON(value))
		if version == 0 {
			return core.PermissionRequirements{"settings.create"}, nil
		}
		changes := core.JSONChanges(core.DecodeJSON([]byte(previous)), core.DecodeJSON(value))
		if key == "clinic" {
			changes = clinicPermissionChanges([]byte(previous), value)
		}
		if key == "security" {
			changes = securityPermissionChanges([]byte(previous), value)
		}
		return changes.Requirements("settings.create", "settings.manage", "settings.delete"), nil
	})
	ctx = core.WithApplicationScopes(ctx, func(*sql.Tx) ([]string, error) { return affectedApplications, nil })
	result, err := s.e.Command(ctx, a, core.Key(r), "settings.update", key, b, func(tx *sql.Tx) (any, error) {
		if key == "clinic" && (b.Section == "" || b.Section == "identity") {
			var c config.Clinic
			json.Unmarshal(b.Value, &c)
			if c.Logo != "" {
				var n int
				if err := tx.QueryRow("SELECT COUNT(*) FROM public_assets WHERE id=? AND kind='logo'", strings.TrimPrefix(c.Logo, "/api/v1/public/branding/")).Scan(&n); err != nil {
					return nil, err
				}
				if n != 1 {
					return nil, core.E("configuration_required", 400)
				}
			}
		}
		var version int64
		var previousSecurity string
		err := tx.QueryRow("SELECT version,value FROM settings WHERE key=?", key).Scan(&version, &previousSecurity)
		if errors.Is(err, sql.ErrNoRows) {
			version = 0
		} else if err != nil {
			return nil, err
		}
		if version != b.Version {
			return nil, core.E("conflict", 409)
		}
		value := b.Value
		if patch != nil {
			var previous string
			if version != 0 {
				if err := tx.QueryRow("SELECT value FROM settings WHERE key=?", key).Scan(&previous); err != nil {
					return nil, err
				}
			}
			value, err = mergeClinicSection(previous, patch)
			if err != nil {
				return nil, err
			}
		}
		// A shared-key request with no changed application is a true no-op.
		// Do not change even the version/timestamp of a closed sibling.
		if version != 0 && len(affectedApplications) == 0 {
			return map[string]any{"version": version, "value": value}, nil
		}
		_, err = tx.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=excluded.version,updated_at=excluded.updated_at", key, string(value), version+1, core.Time(s.e.Now()))
		if err == nil && key == "schedule" {
			_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,'holiday.calendar.changed','availability',?)", core.ID(), a.ID, core.Time(s.e.CommandTime(tx)))
		}
		if err == nil && key == "security" && guardianMessagingChanged(previousSecurity, value) {
			// Open guardian and team conversations refresh the composer policy.
			_, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,'messaging.policy.changed','messages',?)", core.ID(), a.ID, core.Time(s.e.CommandTime(tx)))
		}
		return map[string]any{"version": version + 1, "value": value}, err
	})
	core.Handle(w, r, projectSettingResult(a, key, result), err)
}
// First-time creation of an owned partition inside the shared security setting
// (guardianMessages vs session/portal security) is a create operation rather
// than an edit of existing values.
func securityPermissionChanges(previous, incoming []byte) core.PermissionChanges {
	oldMap, _ := core.DecodeJSON(previous).(map[string]any)
	nextMap, _ := core.DecodeJSON(incoming).(map[string]any)
	var out core.PermissionChanges
	merge := func(other core.PermissionChanges) {
		out.Create = out.Create || other.Create
		out.Update = out.Update || other.Update
		out.Delete = out.Delete || other.Delete
	}
	partition := func(fields ...string) {
		before, after := map[string]any{}, map[string]any{}
		for _, f := range fields {
			if v, ok := oldMap[f]; ok {
				before[f] = v
			}
			if v, ok := nextMap[f]; ok {
				after[f] = v
			}
		}
		if len(before) == 0 && len(after) > 0 {
			out.Create = true
			return
		}
		merge(core.JSONChanges(before, after))
	}
	partition("guardianPortalEnabled", "sessionMinutes", "guardianSessionMinutes", "remoteStaffEnabled", "remoteGuardianEnabled")
	partition("guardianMessages")
	return out
}

// guardianMessagingChanged compares the effective guardian messaging policy of
// two stored security values; an unreadable previous value counts as a change.
func guardianMessagingChanged(previous string, next json.RawMessage) bool {
	before, errBefore := core.GuardianMessagingFromSecurity(previous)
	after, errAfter := core.GuardianMessagingFromSecurity(string(next))
	return errBefore != nil || errAfter != nil || before != after
}
func (s *Service) users(w http.ResponseWriter, r *http.Request) { s.managedUsers(w, r) }

func grants(a core.Actor, p []string) bool {
	known := map[string]bool{}
	for _, v := range Permissions {
		known[v] = true
	}
	for _, v := range p {
		if !known[v] || !a.Can(v) {
			return false
		}
	}
	return true
}
func (s *Service) profile(w http.ResponseWriter, r *http.Request) {
	a := core.ActorFrom(r.Context())
	profile, err := readAccountProfile(r.Context(), s.e.DB, a.ID, true)
	core.Handle(w, r, profile, err)
}
func (s *Service) updateProfile(w http.ResponseWriter, r *http.Request) {
	var b struct {
		accountProfileInput
		Address *string `json:"address,omitempty"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if err := b.normalize(); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !validGuardianFieldLength(b.Name, guardianNameLimit) || len(b.Phone) > guardianPhoneLimit {
		core.Fail(w, r, core.E("invalid_input", http.StatusBadRequest))
		return
	}
	if b.Address != nil {
		*b.Address = strings.TrimSpace(*b.Address)
		if !validGuardianFieldLength(*b.Address, guardianAddressLimit) {
			core.Fail(w, r, guardianFieldError("address"))
			return
		}
	}
	a := core.ActorFrom(r.Context())
	result, err := s.e.Command(r.Context(), a, core.Key(r), "profile.update", a.ID, b, func(tx *sql.Tx) (any, error) {
		_, err := tx.ExecContext(r.Context(), "UPDATE users SET name=?,name_en=COALESCE(?,name_en),phone=?,email=COALESCE(?,email),address=COALESCE(?,address) WHERE id=?", b.Name, b.NameEn, b.Phone, b.Email, b.Address, a.ID)
		if err != nil {
			return nil, err
		}
		return readAccountProfile(r.Context(), tx, a.ID, true)
	})
	core.Handle(w, r, result, err)
}
