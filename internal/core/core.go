package core

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

type Actor struct {
	ID                          string                    `json:"id"`
	Name                        string                    `json:"name"`
	NameEn                      string                    `json:"nameEn,omitempty"`
	Portal                      string                    `json:"portal"`
	WorkspaceRole               string                    `json:"workspaceRole,omitempty"`
	RoleNameAr                  string                    `json:"roleNameAr,omitempty"`
	RoleNameEn                  string                    `json:"roleNameEn,omitempty"`
	Permissions                 []string                  `json:"permissions"`
	ApplicationLevels           map[string]int            `json:"applicationLevels,omitempty"`
	ApplicationBaseLevels       map[string]int            `json:"applicationBaseLevels,omitempty"`
	ApplicationScopes           map[string]map[string]int `json:"applicationScopes,omitempty"`
	ApplicationScopesConfigured bool                      `json:"applicationScopesConfigured,omitempty"`
	ApplicationScope            string                    `json:"-"`
	Restricted                  bool                      `json:"mustChangePassword"`
	Language                    string                    `json:"language,omitempty"`
	Theme                       string                    `json:"theme,omitempty"`
}

func (a Actor) Can(p string) bool {
	if a.Restricted {
		return false
	}
	return a.HasAssignedPermission(p)
}

// Assigned authority excludes intrinsic account capabilities.
func (a Actor) HasAssignedPermission(p string) bool {
	if a.Restricted || RetiredBusinessPermission(p) {
		return false
	}
	for _, v := range a.Permissions {
		if v == p || v == "*" {
			return true
		}
	}
	return false
}

type actorKey struct{}

func WithActor(ctx context.Context, a Actor) context.Context {
	return context.WithValue(ctx, actorKey{}, a)
}
func ActorFrom(ctx context.Context) Actor { a, _ := ctx.Value(actorKey{}).(Actor); return a }

type commandAuthorizationKey struct{}

type commandPayloadIdentityKey struct{}
type commandPayloadIdentity struct {
	action string
	value  any
}

// WithCommandPayloadIdentity keeps a scoped patch's retry identity independent
// of server-side sibling fields merged into its effective mutation payload.
func WithCommandPayloadIdentity(ctx context.Context, action string, value any) context.Context {
	return context.WithValue(ctx, commandPayloadIdentityKey{}, commandPayloadIdentity{action, value})
}

// WithCommandAuthorization composes transaction-scoped checks in registration
// order. Every check runs before idempotent replay as well as fresh mutation.
// Checks must use the supplied transaction, not Engine.Exec or Engine.Command.
func WithCommandAuthorization(ctx context.Context, check func(*sql.Tx) error) context.Context {
	if check == nil {
		return ctx
	}
	previous, _ := ctx.Value(commandAuthorizationKey{}).(func(*sql.Tx) error)
	return context.WithValue(ctx, commandAuthorizationKey{}, func(tx *sql.Tx) error {
		if previous != nil {
			if err := previous(tx); err != nil {
				return err
			}
		}
		return check(tx)
	})
}

type Middleware func(string, http.HandlerFunc) http.Handler
type Error struct {
	Code   string
	Status int
}

func (e *Error) Error() string        { return e.Code }
func E(code string, status int) error { return &Error{code, status} }

// DetailedError carries explicitly selected response data, without adding it to logs.
type DetailedError struct {
	Err     error
	Details any
}

func (e *DetailedError) Error() string         { return e.Err.Error() }
func (e *DetailedError) Unwrap() error         { return e.Err }
func WithDetails(err error, details any) error { return &DetailedError{Err: err, Details: details} }
func Require(a Actor, p string) error {
	if !a.Can(p) {
		return E("forbidden", 403)
	}
	return nil
}
func ID() string {
	u, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}
	return u.String()
}
func JSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(b)
}
func Time(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }
func Now() string             { return Time(time.Now()) }

type Engine struct {
	DB               *sql.DB
	Now              func() time.Time
	mu               writerGate
	commandTimes     sync.Map // *sql.Tx -> the command's serialization instant
	commandResources sync.Map // *sql.Tx -> extra resource effects discovered by domain callbacks
	applicationMu    sync.Mutex
	applicationLocks map[string]*sync.RWMutex
}

func New(db *sql.DB) *Engine { return &Engine{DB: db, Now: time.Now} }

// Exec serializes infrastructure writes with domain commands. Do not call it from a Command callback.
func (e *Engine) Exec(ctx context.Context, query string, args ...any) (sql.Result, error) {
	if err := e.mu.Lock(ctx); err != nil {
		return nil, err
	}
	defer e.mu.Unlock()
	return e.DB.ExecContext(ctx, query, args...)
}

// WriteTransaction atomically batches infrastructure writes under the same
// serialization lock as commands. Domain mutations must still use Command.
// The callback must use tx, never nested Engine or DB writes.
func (e *Engine) WriteTransaction(ctx context.Context, fn func(*sql.Tx) error) error {
	if err := e.mu.Lock(ctx); err != nil {
		return err
	}
	defer e.mu.Unlock()
	tx, err := e.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}
func (e *Engine) Command(ctx context.Context, a Actor, key, action, resource string, payload any, fn func(*sql.Tx) (any, error)) (any, error) {
	// Retired business actions cannot execute or replay historical receipts.
	if strings.HasPrefix(action, "task.") || RetiredBusinessCommand(action) {
		return nil, E("not_found", 404)
	}
	if action == "record.restrict" || action == "test.restrict" {
		return nil, E("clinical_visibility_retired", 410)
	}
	if strings.TrimSpace(key) == "" || len(key) > 128 {
		return nil, E("idempotency_required", 400)
	}
	if a.ID == "" {
		return nil, E("unauthorized", 401)
	}
	// Protected identities cannot be deleted or locked, including by replaying
	// historical receipts. Only the administrator's permissions remain fixed.
	if action == "system_role.update" && IsFixedSystemRole(resource) || action == "system_role.delete" && IsProtectedSystemRole(resource) {
		return nil, E("protected_system_role", 403)
	}
	if action == "data.close" || action == "data.open" {
		body := applicationMap(DecodeJSON([]byte(JSON(payload))))
		target := applicationMap(body["resource"])
		roleID, _ := target["resourceId"].(string)
		if target["applicationId"] == "roles" && target["resourceType"] == "system-role" && IsProtectedSystemRole(roleID) {
			return nil, E("protected_system_role", 403)
		}
	}
	if action == "certificate.renew" && a.Portal != "staff" {
		return nil, E("forbidden", 403)
	}
	release, err := e.commandApplicationBarrier(ctx, action, resource)
	if err != nil {
		return nil, err
	}
	defer release()
	identity := payload
	if supplied, ok := ctx.Value(commandPayloadIdentityKey{}).(commandPayloadIdentity); ok && supplied.action == action {
		identity = supplied.value
	}
	digest := sha256.Sum256([]byte(JSON(identity)))
	hash := hex.EncodeToString(digest[:])
	if err := e.mu.Lock(ctx); err != nil {
		return nil, err
	}
	defer e.mu.Unlock()
	commandInstant := e.Now()
	// Rollover is durable even when the following domain command fails.
	if err = e.syncWorkdayLocked(ctx, commandInstant); err != nil {
		return nil, err
	}
	tx, err := e.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	e.commandTimes.Store(tx, commandInstant)
	defer e.commandTimes.Delete(tx)
	e.commandResources.Store(tx, &[]DataResource{})
	defer e.commandResources.Delete(tx)
	if authorize, ok := ctx.Value(commandAuthorizationKey{}).(func(*sql.Tx) error); ok {
		if err := authorize(tx); err != nil {
			return nil, err
		}
	}
	current := a
	// Bootstrap and password replacement already validate their own credentials;
	// they intentionally run before an unrestricted staff session exists.
	if action != "clinic.setup" && action != "password.change" && !(action == "branding.upload" && a.ID == "installation") {
		current, err = commandActor(ctx, tx, a)
		if err != nil {
			return nil, err
		}
	}
	var oldAction, oldResource, oldHash, response string
	err = tx.QueryRowContext(ctx, "SELECT action,resource,payload_hash,response FROM commands WHERE actor_id=? AND command_key=?", a.ID, key).Scan(&oldAction, &oldResource, &oldHash, &response)
	if err == nil {
		if oldAction != action || oldResource != resource || oldHash != hash {
			return nil, E("idempotency_conflict", 409)
		}
		var saved string
		required := PermissionRequirements{}
		permissionErr := tx.QueryRowContext(ctx, "SELECT requirements FROM command_permissions WHERE actor_id=? AND command_key=?", a.ID, key).Scan(&saved)
		if permissionErr == nil {
			permissionErr = json.Unmarshal([]byte(saved), &required)
		} else if errors.Is(permissionErr, sql.ErrNoRows) {
			required, permissionErr = commandPermissions(ctx, tx, current, action, resource, payload, true)
		}
		if permissionErr != nil {
			return nil, permissionErr
		}
		if err = RequirePermissions(current, required); err != nil {
			return nil, err
		}
		if err = RequirePermissions(a, required); err != nil {
			return nil, err
		}
		if err = requireOpenOperationalVisit(ctx, tx, action, resource); err != nil {
			return nil, err
		}
		var scopeReceipt string
		var scopes []string
		scopeErr := tx.QueryRowContext(ctx, "SELECT applications FROM command_applications WHERE actor_id=? AND command_key=?", a.ID, key).Scan(&scopeReceipt)
		if scopeErr == nil {
			scopeErr = json.Unmarshal([]byte(scopeReceipt), &scopes)
		} else if errors.Is(scopeErr, sql.ErrNoRows) {
			// Older receipts predate affected-application metadata. The command
			// already changed its funding/role state, so conservatively use
			// every possible original effect rather than today's reduced diff.
			scopes, scopeErr = legacyApplicationScopes(ctx, current, action, resource, payload)
		}
		if scopeErr != nil {
			return nil, scopeErr
		}
		if err = checkApplicationScopes(ctx, tx, scopes); err != nil {
			return nil, err
		}
		var accessLevels map[string]int
		var targets []DataResource
		var levelsJSON, targetsJSON string
		accessErr := tx.QueryRowContext(ctx, "SELECT levels,resources FROM command_access WHERE actor_id=? AND command_key=?", a.ID, key).Scan(&levelsJSON, &targetsJSON)
		if accessErr == nil {
			accessErr = json.Unmarshal([]byte(levelsJSON), &accessLevels)
			if accessErr == nil {
				accessErr = json.Unmarshal([]byte(targetsJSON), &targets)
			}
		} else if errors.Is(accessErr, sql.ErrNoRows) {
			accessLevels, accessErr = commandApplicationLevels(ctx, tx, current, action, resource, payload, scopes, required)
			if accessErr == nil && action == "settings.update" {
				for _, id := range scopes {
					accessLevels[id] = 3
					for _, clause := range required {
						for _, p := range strings.Split(clause, "|") {
							if n := applicationPermissionLevel(id, p); n > accessLevels[id] {
								accessLevels[id] = n
							}
						}
					}
				}
			}
			if accessErr == nil {
				targets, accessErr = CommandDataResources(ctx, tx, current, action, resource, payload, true)
			}
		}
		if accessErr != nil {
			return nil, accessErr
		}
		if err = requireCommandApplicationLevels(a, current, accessLevels); err != nil {
			return nil, err
		}
		if err = checkDataResources(ctx, tx, targets); err != nil {
			return nil, err
		}
		var result any
		if err = json.Unmarshal([]byte(response), &result); err != nil {
			return nil, err
		}
		return result, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	required, err := commandPermissions(ctx, tx, current, action, resource, payload, false)
	if err != nil {
		return nil, err
	}
	if err = RequirePermissions(current, required); err != nil {
		return nil, err
	}
	if err = RequirePermissions(a, required); err != nil {
		return nil, err
	}
	if err = requireOpenOperationalVisit(ctx, tx, action, resource); err != nil {
		return nil, err
	}
	scopes, err := resolveApplicationScopes(ctx, tx, current, action, resource, payload)
	if err != nil {
		return nil, err
	}
	if err = checkApplicationScopes(ctx, tx, scopes); err != nil {
		return nil, err
	}
	accessLevels, err := commandApplicationLevels(ctx, tx, current, action, resource, payload, scopes, required)
	if err != nil {
		return nil, err
	}
	if err = requireCommandApplicationLevels(a, current, accessLevels); err != nil {
		return nil, err
	}
	targets, err := CommandDataResources(ctx, tx, current, action, resource, payload, false)
	if err != nil {
		return nil, err
	}
	if err = checkDataResources(ctx, tx, targets); err != nil {
		return nil, err
	}
	result, err := fn(tx)
	if err != nil {
		return nil, err
	}
	if extra, ok := e.commandResources.Load(tx); ok {
		targets = append(targets, (*extra.(*[]DataResource))...)
	}
	if err = e.reconcileWorkday(ctx, tx, commandInstant); err != nil {
		return nil, err
	}
	stamp := Time(commandInstant)
	encoded := JSON(result)
	if _, err = tx.ExecContext(ctx, "INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES(?,?,?,?,?,?,?)", a.ID, key, action, resource, hash, encoded, stamp); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES(?,?,?)", a.ID, key, JSON(sortedRequirements(required))); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO command_applications(actor_id,command_key,applications) VALUES(?,?,?)", a.ID, key, JSON(scopes)); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO command_access(actor_id,command_key,levels,resources) VALUES(?,?,?,?)", a.ID, key, JSON(accessLevels), JSON(targets)); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES(?,?,?,?,?,?)", ID(), a.ID, action, resource, stamp, RequestID(ctx)); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,?,?,?)", ID(), a.ID, action, resource, stamp); err != nil {
		return nil, err
	}
	if err = tx.Commit(); err != nil {
		return nil, err
	}
	return result, nil
}

type requestKey struct{}

func WithRequest(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, requestKey{}, id)
}
func RequestID(ctx context.Context) string { id, _ := ctx.Value(requestKey{}).(string); return id }
func Decode(r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return E("invalid_input", 400)
	}
	var extra any
	if err := dec.Decode(&extra); !errors.Is(err, io.EOF) {
		return E("invalid_input", 400)
	}
	return nil
}
func Reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]any{"data": v})
}

var messages = map[string][2]string{
	"certificate_changed":             {"تم تغيير شهادة الاتصال؛ حدّث حالة النظام وراجع الشهادة قبل التجديد مجددًا", "The certificate changed. Refresh system health and review it before renewing again."},
	"certificate_renewal_unavailable": {"تجديد الشهادة غير متاح في وضع التشغيل الحالي؛ استخدم صيانة جهاز المضيف", "Certificate renewal is unavailable in this runtime. Use host maintenance."},
	"certificate_authority_invalid":   {"تعذر التحقق من شهادة ثقة العيادة أو ملفات الاتصال؛ راجع ساعة المضيف وإعدادات الشهادة", "The clinic trust authority or TLS material could not be verified. Check the host clock and certificate setup."},
	"certificate_renewal_failed":      {"تعذر إكمال تجديد الشهادة؛ حدّث حالة النظام وتحقق من صلاحيتها قبل إعادة المحاولة", "Certificate renewal could not be completed. Refresh system health and check validity before retrying."},
	"data_closed":                     {"البيانات مغلقة للتعديل؛ يجب فتحها قبل تغييرها", "This resource is closed for editing. Reopen it before changing it."},
	"invalid_application_level":       {"راجع التطبيق ومستوى الصلاحية المحدد", "Check the application and selected access level."},
	"workday_definition_required":     {"تعريف يوم عمل العيادة مفعّل؛ احتفظ به عند حفظ ساعات العمل", "The clinic workday is active. Keep its definition when saving working hours."},
	"visit_closed":                    {"الزيارة مغلقة؛ حدّث الصفحة وافتحها من سجل زيارات المريض لتعديل بيانات الكشف", "This visit is closed. Refresh and open it from the patient's visit history to edit clinical data."},
	"application_closed":              {"التطبيق مغلق؛ الإضافة والتعديل غير متاحين حتى إعادة فتحه", "This application is closed. Reopen it before changing data."},
	"forbidden":                       {"ليس لديك تصريح لتنفيذ هذا الإجراء", "You do not have permission for this action"}, "unauthorized": {"يرجى تسجيل الدخول", "Please sign in"}, "invalid_input": {"راجع البيانات المطلوبة والمحاولة مرة أخرى", "Check the required information and try again"}, "conflict": {"تم تغيير البيانات؛ حدّث الصفحة وحاول مجدداً", "The data changed; refresh and try again"}, "internal": {"تعذر إتمام الطلب؛ اتصل بالمسؤول", "The request could not be completed; contact the administrator"},
	"idempotency_required": {"معرّف الطلب مطلوب", "A command identifier is required"}, "idempotency_conflict": {"معرّف الطلب مستخدم لطلب مختلف", "This command identifier was used for a different request"}, "not_found": {"العنصر غير متاح", "The item is unavailable"},
}

func Fail(w http.ResponseWriter, r *http.Request, err error) {
	err = ClassifyStorageError(err)
	code, status := "internal", 500
	var typed *Error
	if errors.As(err, &typed) {
		code, status = typed.Code, typed.Status
	}
	if status >= 500 {
		slog.Error("request could not be completed", "requestId", RequestID(r.Context()), "code", code)
	}
	m, ok := messages[code]
	if !ok {
		if status == 409 {
			m = messages["conflict"]
		} else {
			m = messages["invalid_input"]
		}
	}
	lang := 0
	if strings.HasPrefix(r.Header.Get("Accept-Language"), "en") {
		lang = 1
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	body := map[string]any{"code": code, "message": m[lang], "requestId": RequestID(r.Context())}
	var detailed *DetailedError
	if errors.As(err, &detailed) && status < 500 {
		body["details"] = detailed.Details
		if message := measurementErrorMessage(detailed.Details, lang); message != "" {
			body["message"] = message
		}
		if code == "clinic_holiday" {
			if message := holidayErrorMessage(detailed.Details, lang); message != "" {
				body["message"] = message
			}
		}
	}
	json.NewEncoder(w).Encode(map[string]any{"error": body})
}
func Key(r *http.Request) string { return r.Header.Get("Idempotency-Key") }
func Handle(w http.ResponseWriter, r *http.Request, result any, err error) {
	if err != nil {
		Fail(w, r, err)
	} else {
		Reply(w, 200, result)
	}
}
func Version(tx *sql.Tx, ctx context.Context, table, id string, want int64) error {
	allowed := map[string]bool{"patients": true, "appointments": true, "visits": true, "records": true, "test_orders": true, "refunds": true, "print_templates": true}
	if !allowed[table] {
		return E("invalid_input", 400)
	}
	var actual int64
	err := tx.QueryRowContext(ctx, "SELECT version FROM "+table+" WHERE id=?", id).Scan(&actual)
	if errors.Is(err, sql.ErrNoRows) {
		return E("not_found", 404)
	}
	if err != nil {
		return err
	}
	if want != actual {
		return E("conflict", 409)
	}
	return nil
}
