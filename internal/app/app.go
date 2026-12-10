package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"github.com/coder/websocket"
	"github.com/misktech/praxisrx/internal/auth"
	"github.com/misktech/praxisrx/internal/clinic"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/documents"
	"github.com/misktech/praxisrx/internal/operations"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Change the product version only when the user explicitly requests a new
// release. Ordinary edits and rebuilds retain the current version.
const Version = platform.ProductVersion

type App struct {
	walMonitor          *store.WALMonitor
	Config              platform.Runtime
	Engine              *core.Engine
	Auth                *auth.Service
	Vault               *platform.Vault
	Backup              *platform.Backup
	mux                 *http.ServeMux
	assets              fs.FS
	active              atomic.Int64
	startedAt           time.Time
	lifetime            context.Context
	cancel              context.CancelFunc
	instance            io.Closer
	updateRead          func() (*platform.UpdateBarrier, error)
	policyDefaultsMu    sync.Mutex
	policyDefaultsReady bool
	notificationLocks   keyedLocks
	staticGzip          staticGzip
	certificateMu       sync.Mutex
	certificateProvider *platform.TLSCertificateProvider
	internet            *internetAccess
	pulseOnce           sync.Once
	pulses              *pulseHub
}

func New(ctx context.Context, c platform.Runtime, assets fs.FS) (*App, error) {
	return NewWithConfigDir(ctx, c, assets, "")
}

func NewWithConfigDir(ctx context.Context, c platform.Runtime, assets fs.FS, configDir string) (*App, error) {
	if err := c.Validate(); err != nil {
		return nil, err
	}
	if err := platform.CheckProtectedStorage(c); err != nil {
		return nil, err
	}
	instance, err := platform.AcquireInstanceLock(c.DataDir)
	if err != nil {
		return nil, err
	}
	release := true
	defer func() {
		if release {
			instance.Close()
		}
	}()
	dbPath := filepath.Join(c.DataDir, "clinic.db")
	_, statErr := os.Stat(dbPath)
	create := errors.Is(statErr, os.ErrNotExist)
	markerPath := filepath.Join(c.DataDir, "installation.marker")
	if create {
		if _, err := os.Stat(markerPath); err == nil {
			return nil, errors.New("clinic database is missing from an established installation; restore the clinic before starting")
		}
	}
	v, err := platform.OpenVaultWithState(c.DataDir, c.StateDir, c.Development, create)
	if err != nil {
		return nil, err
	}
	db, err := store.Open(ctx, dbPath)
	if err != nil {
		return nil, err
	}
	if err = deletePendingBlobs(ctx, db, v); err != nil {
		db.Close()
		return nil, err
	}
	e := core.New(db)
	if err = os.WriteFile(markerPath, []byte("PraxisRX data installation v1\n"), 0600); err != nil {
		db.Close()
		return nil, err
	}
	backup, err := platform.NewBackup(e, v, c.DataDir, c.BackupDir)
	if err != nil {
		db.Close()
		return nil, err
	}
	tokenPath := filepath.Join(c.EffectiveStateDir(), "bootstrap.token")
	var users int
	if err = db.QueryRow("SELECT COUNT(*) FROM users WHERE portal='staff'").Scan(&users); err != nil {
		db.Close()
		return nil, err
	}
	token := ""
	if users == 0 {
		raw, err := os.ReadFile(tokenPath)
		if errors.Is(err, os.ErrNotExist) {
			b := make([]byte, 32)
			if _, err = rand.Read(b); err != nil {
				db.Close()
				return nil, err
			}
			token = base64.RawURLEncoding.EncodeToString(b)
			if err = os.WriteFile(tokenPath, []byte(token), 0600); err != nil {
				db.Close()
				return nil, err
			}
		} else if err != nil {
			db.Close()
			return nil, err
		} else {
			token = strings.TrimSpace(string(raw))
		}
	}
	lifetime, cancel := context.WithCancel(ctx)
	a := &App{Config: c, Engine: e, Vault: v, Backup: backup, mux: http.NewServeMux(), assets: assets, lifetime: lifetime, cancel: cancel, instance: instance, startedAt: time.Now()}
	a.updateRead = platform.NewUpdateBarrierReader(configDir)
	a.internet = newInternetAccess(a)
	a.Auth = auth.New(e, auth.Options{Development: c.Development, BootstrapToken: token, Origins: []string{c.LANOrigin}, ExtraOrigins: a.internetOrigins, PortalOrigins: a.internetPortalOrigins, BackupDirectory: c.BackupDir, SecretFingerprint: v.Fingerprint})
	if err = a.ensureDefaultPolicies(ctx); err != nil && !errors.Is(err, platform.ErrUpdateMaintenance) {
		cancel()
		db.Close()
		return nil, err
	}
	a.Auth.Register(a.mux)
	a.registerNotificationSettings()
	a.registerCommandReceipts()
	a.mux.Handle("GET /api/v1/staff/drafts/key", a.Auth.Middleware("", a.draftRecoveryKey))
	operationsService := operations.New(e)
	operationsService.SetGuardianPolicyCheck(a.Auth.GuardianPoliciesAcknowledgedTx)
	operationsService.Register(a.mux, a.Auth.Middleware)
	clinic.New(e).Register(a.mux, a.Auth.Middleware)
	documents.New(e, v).Register(a.mux, a.Auth.Middleware)
	a.registerFiles()
	a.registerGuardianTestSubmissionFiles()
	a.registerMessages()
	a.registerBookingRequestFiles()
	a.registerOperations()
	a.registerInternetAccess()
	a.mux.HandleFunc("GET /api/v1/public/openapi", a.contract)
	a.mux.HandleFunc("POST /api/v1/setup/branding", a.setupLogo)
	a.mux.HandleFunc("GET /api/v1/public/branding/{id}", a.publicLogo)
	a.mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		core.Reply(w, 200, map[string]string{"status": "available"})
	})
	a.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { core.Fail(w, r, core.E("not_found", 404)) })
	a.mux.HandleFunc("/", a.static)
	if a.updateWorkAllowed() {
		if err = a.Engine.SyncWorkday(ctx); err != nil {
			cancel()
			db.Close()
			return nil, err
		}
	}
	a.startWorkdayClock()
	if !a.Config.Development {
		a.startOperationalMonitor()
	}
	a.walMonitor = store.NewWALMonitor(a.Engine.DB, dbPath)
	go a.walMonitor.Run(a.lifetime, a.updateWorkAllowed)
	release = false
	return a, nil
}

func (a *App) ensureDefaultPolicies(ctx context.Context) error {
	a.policyDefaultsMu.Lock()
	defer a.policyDefaultsMu.Unlock()
	if a.policyDefaultsReady {
		return nil
	}
	barrier, err := a.updateState()
	if err != nil || barrier != nil {
		return platform.ErrUpdateMaintenance
	}
	if err := a.Auth.InitializeSystemRoles(ctx); err != nil {
		return err
	}
	if err := auth.EnsureDefaultPolicies(ctx, a.Engine.DB, a.Engine.Now); err != nil {
		return err
	}
	if err := a.ensureNotificationPolicy(ctx); err != nil {
		return err
	}
	// Failed or deferred attempts remain eligible for the next normal request.
	// Successful initialization is remembered only after the transaction commits.
	a.policyDefaultsReady = true
	return nil
}

func (a *App) Close() error {
	a.internet.Close()
	a.cancel()
	if a.Backup != nil {
		a.Backup.Close()
	}
	err := a.Engine.DB.Close()
	lockErr := a.instance.Close()
	if err != nil {
		return err
	}
	return lockErr
}
func (a *App) Handler(mode string) http.Handler {
	// The bootstrap is included in the document to avoid a blank first paint.
	// Authorize only its exact bundled bytes, without permitting arbitrary inline JS.
	scriptHashes := ""
	if a.assets != nil {
		if script, err := fs.ReadFile(a.assets, "startup.js"); err == nil {
			// HTML normalizes line endings before CSP hashes inline script text.
			canonical := strings.ReplaceAll(strings.ReplaceAll(string(script), "\r\n", "\n"), "\r", "\n")
			digest := sha256.Sum256([]byte(canonical))
			scriptHashes += " 'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'"
		}
	}
	policy := contentSecurityPolicy(scriptHashes)
	staticHeaders := staticSecurityHeaders()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := core.ID()
		r = r.WithContext(core.WithListener(core.WithRequest(r.Context(), id), mode))
		w.Header().Set("X-Request-ID", id)
		for _, header := range staticHeaders {
			w.Header().Set(header.name, header.value)
		}
		w.Header().Set("Content-Security-Policy", policy)
		if !a.Config.Development {
			w.Header().Set("Strict-Transport-Security", "max-age=31536000")
		}
		defer func() {
			if recover() != nil {
				slog.Error("request failed", "requestId", id)
				core.Fail(w, r, core.E("internal", 500))
			}
		}()
		// The LAN certificate also names this computer and its IP addresses, but
		// sessions, CSRF origins and the installed app belong to one clinic
		// address. Another name would load pages yet fail every save, so send
		// browsers to the clinic address instead.
		if mode == "lan" && a.Config.LANOrigin != "" && r.Host != "" && !strings.EqualFold(r.Host, lanOriginHost(a.Config.LANOrigin)) {
			w.Header().Set("Cache-Control", "no-store")
			if strings.HasPrefix(r.URL.Path, "/api/") || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
				core.Fail(w, r, core.E("use_clinic_address", http.StatusMisdirectedRequest))
				return
			}
			http.Redirect(w, r, strings.TrimRight(a.Config.LANOrigin, "/")+r.URL.RequestURI(), http.StatusTemporaryRedirect)
			return
		}
		// Public-address rules are checked before maintenance endpoints and
		// initialization work.
		if mode == "internet" && !a.internetRequestAllowed(w, r) {
			return
		}
		if a.updateRequest(w, r) {
			return
		}
		if err := a.ensureDefaultPolicies(r.Context()); err != nil {
			if errors.Is(err, platform.ErrUpdateMaintenance) {
				w.Header().Set("Cache-Control", "no-store")
				core.Fail(w, r, core.E("update_maintenance", 503))
			} else {
				core.Fail(w, r, err)
			}
			return
		}
		if mode != "lan" && mode != "development" {
			r.Header.Del("X-Forwarded-For")
		}
		if strings.HasPrefix(r.URL.Path, "/api/v1/guardian/") && r.URL.Path != "/api/v1/guardian/auth/logout" {
			if err := core.RequireGuardianPortal(r.Context(), a.Engine.DB); err != nil {
				core.Fail(w, r, err)
				return
			}
			ctx := core.WithCommandAuthorization(r.Context(), func(tx *sql.Tx) error {
				return core.RequireGuardianPortal(r.Context(), tx)
			})
			r = r.WithContext(ctx)
		}
		if !a.Config.Development && r.Method != "GET" && r.Method != "HEAD" && strings.HasPrefix(r.URL.Path, "/api/v1/") && !setupCommand(r.URL.Path) {
			status := a.Backup.Status()
			if !a.Backup.Ready() || status["lastSuccess"] == "" {
				core.Fail(w, r, core.E("backup_setup_required", 503))
				return
			}
			if err := platform.CheckProtectedStorage(a.Config); err != nil {
				core.Fail(w, r, core.E("storage_protection_unavailable", 503))
				return
			}
		}
		a.mux.ServeHTTP(w, r)
	})
}
func lanOriginHost(origin string) string {
	if u, err := url.Parse(origin); err == nil {
		return u.Host
	}
	return ""
}
func setupCommand(path string) bool {
	return path == "/api/v1/setup" || strings.HasPrefix(path, "/api/v1/setup/") || strings.Contains(path, "/auth/") || strings.HasPrefix(path, "/api/v1/staff/backups") || strings.HasPrefix(path, "/api/v1/staff/settings/") || strings.HasPrefix(path, "/api/v1/staff/policies")
}
func (a *App) static(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" && r.Method != "HEAD" {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	if a.assets == nil {
		http.Error(w, "PWA assets unavailable", 503)
		return
	}
	name := strings.TrimPrefix(r.URL.Path, "/")
	if name == "" {
		name = "index.html"
	}
	if strings.Contains(name, "..") || !fs.ValidPath(name) {
		http.NotFound(w, r)
		return
	}
	if strings.HasSuffix(name, ".gz") && gzipAsset(strings.TrimSuffix(name, ".gz")) {
		http.NotFound(w, r)
		return
	}
	if name == "manifest.webmanifest" {
		a.pwaManifest(w, r)
		return
	}
	// FileServer redirects /index.html to ./, but the version-pinned worker
	// must fetch the canonical document with redirects disabled. Serve it below.
	if info, err := fs.Stat(a.assets, name); err == nil && !info.IsDir() && name != "index.html" {
		if strings.HasPrefix(name, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if a.staticGzip.serve(w, r, a.assets, name, info) {
			return
		}
		http.FileServer(http.FS(a.assets)).ServeHTTP(w, r)
		return
	}
	file, err := a.assets.Open("index.html")
	if err != nil {
		http.Error(w, "PWA assets unavailable", 503)
		return
	}
	defer file.Close()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	if info, err := file.Stat(); err == nil && a.staticGzip.serve(w, r, a.assets, "index.html", info) {
		return
	}
	http.ServeContent(w, r, "index.html", time.Time{}, readSeeker(file))
}

type seekable interface {
	Read([]byte) (int, error)
	Seek(int64, int) (int64, error)
}

func readSeeker(f fs.File) seekable {
	if s, ok := f.(seekable); ok {
		return s
	}
	panic("embedded asset must support seeking")
}
func (a *App) Background(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()
	runBackupSchedule(ctx, ticker.C, func() bool { return a.updateWorkAllowed() && a.Backup.Ready() }, a.updateWriter(func(ctx context.Context) error {
		_, err := a.Backup.SnapshotIfChanged(ctx)
		return err
	}), a.updateWriter(func(ctx context.Context) error {
		client, err := a.cloud(ctx)
		if err != nil {
			return err
		}
		return a.Backup.UploadR2(ctx, client)
	}))
}
func (a *App) registerOperations() {
	mw := a.Auth.Middleware
	a.mux.Handle("GET /api/v1/staff/health", mw("settings.manage", a.health))
	a.mux.Handle("POST /api/v1/staff/health/incidents/{code}/ack", mw("settings.manage", a.acknowledgeIncident))
	a.mux.Handle("POST /api/v1/staff/health/certificate/renew", mw("settings.manage", a.renewCertificate))
	a.mux.Handle("POST /api/v1/staff/branding/logo", mw("settings.manage", a.logo))
	a.mux.Handle("GET /api/v1/staff/clinical-master-data", mw("clinical.read|clinical.write|results.capture|printing.manage", a.masters))
	a.mux.Handle("POST /api/v1/staff/clinical-master-data/diagnoses", mw("clinical.create", a.addDiagnosis))
	a.mux.Handle("GET /api/v1/staff/backups", mw("backup.manage", a.backups))
	a.mux.Handle("POST /api/v1/staff/backups", mw("backup.create", a.snapshot))
	a.mux.Handle("POST /api/v1/staff/backups/recovery", mw("backup.manage", a.recovery))
	a.mux.Handle("POST /api/v1/staff/backups/export", mw("backup.manage", a.export))
	a.mux.Handle("GET /api/v1/staff/backups/r2", mw("backup.manage", a.cloudSettings))
	a.mux.Handle("POST /api/v1/staff/backups/r2", mw("backup.manage", a.configureCloud))
	a.mux.Handle("POST /api/v1/staff/backups/r2/upload", mw("backup.create", a.uploadCloud))
	for _, p := range []string{"staff", "guardian"} {
		permission := strings.Join(auth.Permissions, "|")
		a.mux.Handle("GET /api/v1/"+p+"/events", mw(permission, a.events))
		a.mux.Handle("GET /api/v1/"+p+"/notifications", mw(permission, a.notifications))
		a.mux.Handle("POST /api/v1/"+p+"/notifications/{id}/read", mw(permission, a.readNotification))
		a.mux.Handle("POST /api/v1/"+p+"/notifications/read-all", mw(permission, a.readAllNotifications))
		a.mux.Handle("POST /api/v1/"+p+"/notifications/{id}/present", mw(permission, a.presentNotification))
	}
}
func (a *App) backups(w http.ResponseWriter, r *http.Request) {
	rows, err := a.Engine.DB.Query("SELECT id,hash,status,created_at,detail FROM backups ORDER BY created_at DESC LIMIT 100")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer rows.Close()
	result := []any{}
	for rows.Next() {
		var id, hash, status, created, detail string
		rows.Scan(&id, &hash, &status, &created, &detail)
		result = append(result, map[string]string{"id": id, "hash": hash, "status": status, "createdAt": created, "detail": detail})
	}
	core.Reply(w, 200, result)
}
func (a *App) snapshot(w http.ResponseWriter, r *http.Request) {
	if err := a.Engine.CheckApplicationPermissions(r.Context(), core.ActorFrom(r.Context()), core.PermissionRequirements{"backup.create"}, map[string]int{"backups-local": 2}); err != nil {
		core.Fail(w, r, err)
		return
	}
	if core.Key(r) == "" {
		core.Fail(w, r, core.E("idempotency_required", 400))
		return
	}
	id, err := a.Backup.Snapshot(platform.WithBackupCommandKey(r.Context(), core.Key(r)))
	core.Handle(w, r, map[string]string{"id": id}, err)
}
func (a *App) recovery(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Passphrase string `json:"passphrase"`
	}
	if err := core.Decode(r, &b); err != nil {
		core.Fail(w, r, err)
		return
	}
	if len([]rune(b.Passphrase)) < 16 || len(b.Passphrase) > 512 {
		core.Fail(w, r, core.E("recovery_passphrase_strength", 400))
		return
	}
	_, err := a.Engine.Command(r.Context(), core.ActorFrom(r.Context()), core.Key(r), "backup.recovery.initialize", "clinic", map[string]string{"passphraseFingerprint": a.Vault.Fingerprint(b.Passphrase)}, func(*sql.Tx) (any, error) {
		if a.Backup.Ready() {
			return nil, core.E("recovery_already_initialized", 409)
		}
		_, err := a.Backup.InitializeRecovery(b.Passphrase)
		return map[string]bool{"initialized": true}, err
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	bytes, err := os.ReadFile(filepath.Join(a.Config.EffectiveStateDir(), "keys", "recovery.pkg"))
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment; filename=PraxisRX-recovery.prxr")
	w.Write(bytes)
}
func (a *App) export(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	required := core.PermissionRequirements{"backup.manage"}
	if actor.ApplicationLevels != nil {
		required = core.PermissionRequirements{"backup.read"}
	}
	if err := a.Engine.CheckApplicationPermissions(r.Context(), actor, required, map[string]int{"backup-export": 1}); err != nil {
		core.Fail(w, r, err)
		return
	}
	if core.Key(r) == "" {
		core.Fail(w, r, core.E("idempotency_required", 400))
		return
	}
	f, err := os.CreateTemp(a.Config.DataDir, ".portable-export-*.zip")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if err = a.Backup.Export(r.Context(), f); err != nil {
		core.Fail(w, r, core.E("backup_export_failed", 503))
		return
	}
	if err = f.Sync(); err != nil {
		core.Fail(w, r, core.E("backup_export_failed", 503))
		return
	}
	if _, err = f.Seek(0, 0); err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", "attachment; filename=PraxisRX-encrypted-export.zip")
	http.ServeContent(w, r, "PraxisRX-encrypted-export.zip", time.Time{}, f)
}

type Event struct {
	Seq       int64  `json:"seq"`
	ID        string `json:"id"`
	Action    string `json:"action"`
	Resource  string `json:"resource"`
	CreatedAt string `json:"createdAt"`
	Read      bool   `json:"read"`
}

func (a *App) visibleEvent(ctx context.Context, user core.Actor, actor, action, resource string) bool {
	if core.RetiredBusinessCommand(action) {
		return false
	}
	if !guardianEventAllowed(user, action) {
		return false
	}
	if action == "workday_rollover" {
		return workdayEventAllowed(user)
	}
	if strings.HasPrefix(action, "task.") {
		return false
	}
	if _, visible, handled, err := a.receptionEvent(ctx, user, actor, Event{Action: action, Resource: resource}); handled || err != nil {
		return err == nil && visible
	}
	if strings.HasPrefix(action, "external.") {
		if user.Portal == "staff" {
			return core.CanAny(user, core.ReadPermissionEntry("results.capture")) || user.Can("clinical.read")
		}
		var patient string
		if a.Engine.DB.QueryRowContext(ctx, "SELECT patient_id FROM external_results WHERE id=?", resource).Scan(&patient) != nil {
			return false
		}
		return a.externalFileScope(ctx, a.Engine.DB, user, patient, resource, false) == nil
	}
	if resource == user.ID && (strings.HasPrefix(action, "user.") || strings.HasPrefix(action, "account.")) {
		return true
	}
	if actor == user.ID && user.Portal == "staff" {
		return true
	}
	if user.Portal == "staff" {
		if strings.HasPrefix(action, "room.") || strings.HasPrefix(action, "visit.") || strings.HasPrefix(action, "appointment.") || strings.HasPrefix(action, "queue.") {
			return user.Can("patients.read")
		}
		if strings.HasPrefix(action, "record.") || strings.HasPrefix(action, "clinical.") || strings.HasPrefix(action, "test.") {
			return user.Can("clinical.read") || (strings.HasPrefix(action, "test.") && core.CanAny(user, core.ReadPermissionEntry("results.capture")))
		}
		if strings.HasPrefix(action, "payment.") || strings.HasPrefix(action, "refund.") || strings.HasPrefix(action, "charge.") || strings.HasPrefix(action, "register.") {
			return core.CanAny(user, core.ReadPermissionEntry("payments.record|refunds.approve|refunds.execute"))
		}
		return core.CanAny(user, core.ReadPermissionEntry("settings.manage"))
	}
	if action == "policy.version" || action == "policy.requirement" {
		// Public-policy metadata prompts the guardian client to recheck acknowledgements.
		return true
	}
	var n int
	if strings.HasPrefix(action, "binding.") {
		if a.Engine.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings WHERE id=? AND guardian_id=?", resource, user.ID).Scan(&n) == nil && n > 0 {
			return true
		}
		if a.Engine.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings WHERE patient_id=? AND guardian_id=? AND revoked_at IS NULL", resource, user.ID).Scan(&n) == nil && n > 0 {
			return true
		}
	}
	if strings.HasPrefix(action, "payment.") || strings.HasPrefix(action, "charge.") || strings.HasPrefix(action, "patient.") {
		if a.Engine.DB.QueryRowContext(ctx, "SELECT COUNT(*) FROM bindings WHERE patient_id=? AND guardian_id=? AND revoked_at IS NULL", resource, user.ID).Scan(&n) == nil && n > 0 {
			return true
		}
	}
	var patient string
	if a.Engine.DB.QueryRowContext(ctx, "SELECT patient_id FROM records WHERE id=?", resource).Scan(&patient) == nil {
		return a.fileScope(ctx, a.Engine.DB, user, patient, resource, "", actor, false) == nil
	}
	if a.Engine.DB.QueryRowContext(ctx, "SELECT patient_id FROM test_orders WHERE id=?", resource).Scan(&patient) == nil {
		return a.fileScope(ctx, a.Engine.DB, user, patient, "", resource, actor, false) == nil
	}
	for _, q := range []string{"SELECT COUNT(*) FROM appointments p JOIN bindings b ON b.patient_id=p.patient_id WHERE p.id=? AND b.guardian_id=? AND b.revoked_at IS NULL", "SELECT COUNT(*) FROM visits p JOIN bindings b ON b.patient_id=p.patient_id WHERE p.id=? AND b.guardian_id=? AND b.revoked_at IS NULL", "SELECT COUNT(*) FROM payments p JOIN bindings b ON b.patient_id=p.patient_id WHERE p.id=? AND b.guardian_id=? AND b.revoked_at IS NULL", "SELECT COUNT(*) FROM charges p JOIN bindings b ON b.patient_id=p.patient_id WHERE p.id=? AND b.guardian_id=? AND b.revoked_at IS NULL", "SELECT COUNT(*) FROM payment_reports p JOIN bindings b ON b.patient_id=p.patient_id WHERE p.id=? AND b.guardian_id=? AND b.revoked_at IS NULL", "SELECT COUNT(*) FROM refunds f JOIN payments p ON p.id=f.payment_id JOIN bindings b ON b.patient_id=p.patient_id WHERE f.id=? AND b.guardian_id=? AND b.revoked_at IS NULL"} {
		if a.Engine.DB.QueryRowContext(ctx, q, resource, user.ID).Scan(&n) == nil && n > 0 {
			return true
		}
	}
	return actor == user.ID && (strings.HasPrefix(action, "profile.") || strings.HasPrefix(action, "child.request"))
}
func (a *App) eventList(ctx context.Context, user core.Actor, after int64) ([]Event, int64, error) {
	rows, err := a.Engine.DB.QueryContext(ctx, "SELECT o.seq,o.id,o.actor_id,o.action,o.resource,o.created_at,EXISTS(SELECT 1 FROM notification_reads nr WHERE nr.user_id=? AND nr.event_id=o.id) FROM outbox o WHERE o.seq>? ORDER BY seq LIMIT 200", user.ID, after)
	if err != nil {
		return nil, after, err
	}
	type scannedEvent struct {
		event Event
		actor string
	}
	all := []scannedEvent{}
	cursor := after
	for rows.Next() {
		var e Event
		var actor string
		if err = rows.Scan(&e.Seq, &e.ID, &actor, &e.Action, &e.Resource, &e.CreatedAt, &e.Read); err != nil {
			rows.Close()
			return nil, after, err
		}
		cursor = e.Seq
		all = append(all, scannedEvent{e, actor})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, after, err
	}
	out := []Event{}
	for _, v := range all {
		projected, visible, err := a.projectEvent(ctx, user, v.actor, v.event)
		if err != nil {
			return nil, after, err
		}
		if visible {
			out = append(out, projected)
		}
	}
	return out, cursor, nil
}
func (a *App) notifications(w http.ResponseWriter, r *http.Request) {
	a.notificationFeed(w, r)
}
func (a *App) readNotification(w http.ResponseWriter, r *http.Request) {
	a.acknowledgeNotification(w, r)
}
func (a *App) events(w http.ResponseWriter, r *http.Request) {
	user := core.ActorFrom(r.Context())
	policiesReady := true
	if user.Portal == "guardian" {
		var err error
		policiesReady, err = a.Auth.GuardianPoliciesAcknowledged(r.Context(), user.ID)
		if err != nil {
			core.Fail(w, r, err)
			return
		}
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{})
	if err != nil {
		return
	}
	defer conn.Close(websocket.StatusNormalClosure, "session closed")
	a.active.Add(1)
	defer a.active.Add(-1)
	ctx := conn.CloseRead(r.Context())
	var cursor int64
	a.Engine.DB.QueryRow("SELECT COALESCE(MAX(seq),0) FROM outbox").Scan(&cursor)
	pulseCursor, pulseWake := a.messagePulses().cursor()
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	// Full access resolution costs several queries. Every access, portal and
	// policy change commits an outbox row, so it is repeated only when the outbox
	// or the session row moves, with a periodic backstop; each tick still runs the
	// one-query session check.
	const revalidateEvery = 5 * time.Second
	lastFingerprint, _, _ := a.Auth.SessionFingerprint(r, user.Portal)
	lastAccessSeq := cursor
	lastRevalidated := time.Now()
	for {
		select {
		case <-ctx.Done():
			return
		case <-a.lifetime.Done():
			return
		case <-pulseWake:
			// Conversation pulses (new message, read receipt, typing) are
			// delivered at once under the session last verified by the ticker.
			_, pulseWake = a.messagePulses().cursor()
			if !policiesReady {
				continue
			}
			if pulseCursor, err = a.deliverMessagePulses(ctx, conn, user, pulseCursor); err != nil {
				return
			}
		case <-ticker.C:
			if !a.updateWorkAllowed() {
				conn.Close(websocket.StatusTryAgainLater, "update maintenance")
				return
			}
			fingerprint, restricted, err := a.Auth.SessionFingerprint(r, user.Portal)
			if err != nil || restricted {
				conn.Close(websocket.StatusPolicyViolation, "session expired")
				return
			}
			var accessSeq int64
			if err = a.Engine.DB.QueryRowContext(ctx, "SELECT COALESCE(MAX(seq),0) FROM outbox").Scan(&accessSeq); err != nil {
				return
			}
			if fingerprint != lastFingerprint || accessSeq != lastAccessSeq || time.Since(lastRevalidated) >= revalidateEvery {
				if user.Portal == "guardian" && core.RequireGuardianPortal(ctx, a.Engine.DB) != nil {
					conn.Close(websocket.StatusPolicyViolation, "portal unavailable")
					return
				}
				current, _, err := a.Auth.SessionActor(r, user.Portal)
				if err != nil || current.Restricted {
					conn.Close(websocket.StatusPolicyViolation, "session expired")
					return
				}
				currentPolicies := true
				if current.Portal == "guardian" {
					currentPolicies, err = a.Auth.GuardianPoliciesAcknowledged(ctx, current.ID)
					if err != nil {
						return
					}
				}
				var action, resource string
				switch {
				case core.JSON(current.Permissions) != core.JSON(user.Permissions) || core.JSON(current.ApplicationLevels) != core.JSON(user.ApplicationLevels) || current.WorkspaceRole != user.WorkspaceRole || current.Name != user.Name || currentPolicies != policiesReady:
					action, resource = "session.changed", current.ID
				case current.WorkflowMode != user.WorkflowMode:
					action, resource = "workflow.mode.changed", "workflow"
				}
				if action != "" {
					b, _ := json.Marshal(Event{Action: action, Resource: resource, CreatedAt: core.Time(a.Engine.Now())})
					if err = conn.Write(ctx, websocket.MessageText, b); err != nil {
						return
					}
				}
				user = current
				policiesReady = currentPolicies
				lastFingerprint, lastAccessSeq, lastRevalidated = fingerprint, accessSeq, time.Now()
			}
			if !policiesReady {
				continue
			}
			if pulseCursor, err = a.deliverMessagePulses(ctx, conn, user, pulseCursor); err != nil {
				return
			}
			events, scanned, err := a.eventList(ctx, user, cursor)
			if err != nil {
				return
			}
			for _, event := range events {
				b, _ := json.Marshal(event)
				if err := conn.Write(ctx, websocket.MessageText, b); err != nil {
					return
				}
			}
			cursor = scanned
		}
	}
}
func ContentHash(data []byte) string {
	sum := sha256.Sum256(data)
	return base64.RawURLEncoding.EncodeToString(sum[:])
}
