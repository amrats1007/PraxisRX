package main

import (
	"context"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/app"
	"github.com/misktech/praxisrx/internal/auth"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
	"github.com/misktech/praxisrx/web"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"os/user"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata"
)

func main() {
	if err := executeArgs(os.Args[1:]); err != nil {
		slog.Error("PraxisRX operation failed", "error", safeOperationError(err))
		os.Exit(1)
	}
}
func execute() error { return executeArgs(os.Args[1:]) }

func safeOperationError(err error) string {
	err = core.ClassifyStorageError(err)
	var domain *core.Error
	if errors.As(err, &domain) {
		return domain.Code
	}
	message := err.Error()
	for _, prefix := range []string{"production requires", "development listener", "development mode", "unsupported command", "--out is required", "output already exists", "output parent directory", "restore requires", "restore drill failed", "recovery passphrase", "both storage devices", "data and backup repositories", "storage attestation", "trusted LAN HTTPS", "origin must be", "listeners require", "configured tunnel", "staff and guardian", "TLS provisioning requires", "TLS material exists", "clinic CA expired", "restored encrypted clinic CA", "SAN must be", "LAN HTTPS origin", "clinic database is missing"} {
		if strings.HasPrefix(message, prefix) {
			return message
		}
	}
	return "operation_failed: check configuration, protected storage, key/recovery readiness and service status; raw database/provider details were withheld"
}
func executeArgs(args []string) error {
	command := "serve"
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		command = args[0]
		args = args[1:]
	}
	allowed := map[string]bool{"serve": true, "release-info": true, "version": true, "start": true, "stop": true, "uninstall": true, "install": true, "init": true, "backup": true, "export": true, "restore": true, "tls": true, "tls-renew": true, "tls-restore": true, "tls-check": true, "tls-resume": true, "storage-guard": true, "recover-staff": true, "restore-drill": true}
	if !allowed[command] {
		return fmt.Errorf("unsupported command; use serve, install, init, backup, export, restore, restore-drill, tls, tls-check, tls-resume, start, stop, uninstall, release-info or version")
	}
	flags := flag.NewFlagSet("clinic-server", flag.ContinueOnError)
	configFile := flags.String("config", "", "Runtime configuration file (required in production)")
	development := flags.Bool("dev", false, "Explicit loopback-only development with isolated synthetic data")
	dataDir := flags.String("data-dir", ".local/clinic", "Development data directory")
	backupDir := flags.String("backup-dir", ".local/backups", "Development encrypted backup repository")
	listen := flags.String("listen", "127.0.0.1:8080", "Development loopback address")
	version := flags.Bool("version", false, "Print version")
	out := flags.String("out", "", "New encrypted recovery package or portable archive file")
	archive := flags.String("archive", "", "Encrypted portable archive to restore")
	recovery := flags.String("recovery", "", "Encrypted recovery package")
	destination := flags.String("destination", "", "Empty protected restore destination")
	scratch := flags.String("scratch", "", "Absent or empty directory for a restore drill; removed afterwards")
	sans := flags.String("san", "", "Comma-separated stable LAN DNS names and IP SANs for TLS")
	username := flags.String("username", "", "Existing administrator's staff username for offline recovery")
	recoveryReason := flags.String("reason", "", "Recorded reason for offline administrator recovery")
	activate := flags.Bool("activate", false, "Explicitly reactivate the existing disabled administrator during recovery")
	resumeTLSRestore := flags.Bool("resume", false, "Reconcile an interrupted offline tls-restore using the original clinic CA")
	activationReason := flags.String("activation-reason", "", "Separate recorded reason for administrator reactivation")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("unexpected positional arguments")
	}
	if *resumeTLSRestore && command != "tls-restore" {
		return fmt.Errorf("--resume requires tls-restore")
	}
	if command == "release-info" {
		return json.NewEncoder(os.Stdout).Encode(platform.CurrentReleaseDescriptor(app.Version))
	}
	if *version || command == "version" {
		fmt.Println("PraxisRX", app.Version)
		return nil
	}
	if command == "start" || command == "stop" || command == "uninstall" {
		return platform.ControlService(command)
	}
	if command == "init" || command == "export" {
		if *out == "" {
			return fmt.Errorf("--out is required before initialization/export")
		}
		if err := newOutputPath(*out); err != nil {
			return err
		}
	}
	if command == "restore" && (*archive == "" || *recovery == "" || *destination == "") {
		return fmt.Errorf("restore requires --archive, --recovery and --destination")
	}
	if command == "recover-staff" {
		if *username == "" || strings.TrimSpace(*recoveryReason) == "" || *recovery == "" || (*activate && strings.TrimSpace(*activationReason) == "") {
			return core.E("invalid_input", 400)
		}
		if !platform.IsAdministrator() {
			return core.E("offline_recovery_unauthorized", 403)
		}
	}
	if command == "restore-drill" {
		return restoreDrill(*archive, *recovery, *scratch, *configFile, *development)
	}
	var cfg platform.Runtime
	var err error
	if *development {
		cfg = platform.Runtime{Development: true, DataDir: *dataDir, BackupDir: *backupDir, Listen: *listen}
		err = cfg.Validate()
	} else {
		if *configFile == "" {
			return fmt.Errorf("production requires --config; isolated development uses --dev")
		}
		cfg, err = platform.LoadRuntime(*configFile)
	}
	if err != nil {
		return err
	}
	if command == "install" && cfg.Development {
		return fmt.Errorf("development mode cannot be installed")
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if command == "storage-guard" {
		if cfg.Development {
			return fmt.Errorf("storage guard is a production service")
		}
		isService, e := platform.IsWindowsService()
		if e != nil {
			return e
		}
		if !isService {
			return fmt.Errorf("storage guard must run through its native installed service")
		}
		return platform.RunNamedService("PraxisRXStorageGuard", func(c context.Context) error { return platform.StorageGuardLoop(c, cfg) })
	}
	if command == "restore" {
		check := cfg
		check.DataDir = *destination
		if err = platform.CheckProtectedStorage(check); err != nil {
			return err
		}
		pkg, e := os.ReadFile(*recovery)
		if e != nil {
			return e
		}
		secret, e := readSecret()
		if e != nil {
			return e
		}
		return platform.RestoreWithState(ctx, *archive, *destination, cfg.StateDir, pkg, secret, cfg.Development)
	}
	if command == "install" {
		if err = platform.CheckProtectedStorage(cfg); err != nil {
			return err
		}
		exe, e := os.Executable()
		if e != nil {
			return e
		}
		path, e := filepath.Abs(*configFile)
		if e != nil {
			return e
		}
		return platform.InstallService(exe, path, cfg.DataDir, cfg.BackupDir)
	}
	if command == "tls" || command == "tls-renew" || command == "tls-restore" || command == "tls-check" || command == "tls-resume" {
		if command == "tls-check" || command == "tls-resume" {
			if _, err = os.Stat(filepath.Join(cfg.DataDir, "clinic.db")); err != nil {
				return fmt.Errorf("clinic database is missing; TLS validation requires existing clinic state")
			}
		}
		if _, markerErr := os.Stat(filepath.Join(cfg.DataDir, "installation.marker")); markerErr == nil {
			if _, dbErr := os.Stat(filepath.Join(cfg.DataDir, "clinic.db")); os.IsNotExist(dbErr) {
				return fmt.Errorf("clinic database is missing from an established installation; restore before TLS maintenance")
			}
		}
		if err = platform.CheckProtectedStorage(cfg); err != nil {
			return err
		}
		if !cfg.Development && (filepath.Clean(cfg.CertificateFile) != filepath.Join(cfg.EffectiveStateDir(), "tls", "server.crt") || filepath.Clean(cfg.PrivateKeyFile) != filepath.Join(cfg.EffectiveStateDir(), "tls", "server.key")) {
			return fmt.Errorf("TLS provisioning requires effective state directory/tls/server.crt and server.key configured paths")
		}
		extra := []string{}
		if *sans != "" {
			for _, s := range strings.Split(*sans, ",") {
				extra = append(extra, strings.TrimSpace(s))
			}
		}
		lock, e := platform.AcquireInstanceLock(cfg.DataDir)
		if e != nil {
			return e
		}
		defer lock.Close()
		v, e := platform.OpenVaultWithState(cfg.DataDir, cfg.StateDir, cfg.Development, command != "tls-check" && command != "tls-resume")
		if e != nil {
			return e
		}
		origin := cfg.LANOrigin
		if cfg.Development && origin == "" {
			origin = "https://localhost"
		}
		if command == "tls-resume" {
			return resumeTLS(ctx, cfg, v, origin, extra)
		}
		if command == "tls-check" {
			db, e := sql.Open("sqlite", filepath.Join(cfg.DataDir, "clinic.db")+"?mode=ro")
			if e != nil {
				return e
			}
			defer db.Close()
			var caBlob string
			if e = db.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&caBlob); e != nil {
				return fmt.Errorf("restored encrypted clinic CA reference unavailable")
			}
			return platform.ValidateTLS(v, origin, caBlob)
		}
		db, e := store.Open(ctx, filepath.Join(cfg.DataDir, "clinic.db"))
		if e != nil {
			return e
		}
		defer db.Close()
		engine := core.New(db)
		var material platform.TLSMaterial
		if command == "tls" {
			material, e = platform.ProvisionTLS(v, origin, extra)
		} else {
			var caBlob string
			if e = db.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&caBlob); e != nil {
				return fmt.Errorf("restored encrypted clinic CA reference unavailable")
			}
			if command == "tls-renew" {
				material, e = platform.RenewTLS(v, caBlob, origin, extra)
			} else if *resumeTLSRestore {
				material, e = platform.ResumeRestoredTLS(v, caBlob, origin, extra)
			} else {
				material, e = platform.RestoreTLS(v, caBlob, origin, extra)
			}
		}
		if e != nil {
			return e
		}
		_, e = engine.Command(ctx, core.Actor{ID: "system:tls", Portal: "system"}, core.ID(), command, "clinic", map[string]any{"caBlobKey": material.CAPrivateBlobKey, "fingerprint": material.Fingerprint}, func(tx *sql.Tx) (any, error) {
			_, err := tx.ExecContext(ctx, "INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1,updated_at=excluded.updated_at", material.CAPrivateBlobKey, core.Now())
			return map[string]any{"fingerprint": material.Fingerprint}, err
		})
		if e != nil {
			return e
		}
		fmt.Println("Public clinic root certificate:", material.RootCertificateFile)
		fmt.Println("Verify SHA256 root fingerprint:", material.Fingerprint)
		return nil
	}
	assets, err := web.Files()
	if err != nil {
		return err
	}
	var secret string
	if command == "init" || command == "recover-staff" {
		secret, err = readSecret()
		if err != nil {
			return err
		}
		if len([]rune(secret)) < 16 || len(secret) > 512 {
			return fmt.Errorf("recovery passphrase needs at least 16 characters and at most 512 UTF-8 bytes")
		}
	}
	var recoveryPackage []byte
	var operatorID string
	if command == "recover-staff" {
		if _, err = os.Stat(filepath.Join(cfg.DataDir, "clinic.db")); err != nil {
			return fmt.Errorf("clinic database is missing; restore before staff recovery")
		}
		recoveryPackage, err = os.ReadFile(*recovery)
		if err != nil {
			return err
		}
		operator, e := user.Current()
		if e != nil {
			return e
		}
		operatorID = operator.Uid
	}
	run := func(parent context.Context) error {
		configDir := ""
		if *configFile != "" {
			configDir = filepath.Dir(*configFile)
		}
		a, e := app.NewWithConfigDir(parent, cfg, assets, configDir)
		if e != nil {
			return e
		}
		defer a.Close()
		logFile, e := platform.OpenRotatingLog(cfg.DataDir, 10<<20, 5)
		if e != nil {
			return e
		}
		defer logFile.Close()
		slog.SetDefault(slog.New(slog.NewJSONHandler(io.MultiWriter(os.Stderr, logFile), nil)))
		switch command {
		case "recover-staff":
			credentials, e := auth.RecoverAdministrator(parent, a.Engine, auth.OfflineRecoveryRequest{CommandKey: core.ID(), Username: *username, OperatorID: operatorID, Reason: *recoveryReason, Activate: *activate, ActivationReason: *activationReason}, func(context.Context) error {
				if !platform.IsAdministrator() {
					return core.E("offline_recovery_unauthorized", 403)
				}
				return a.Backup.AuthorizeRecovery(recoveryPackage, secret)
			})
			if e != nil {
				return e
			}
			fmt.Fprintln(os.Stdout, "Deliver these temporary credentials privately to the named account holder; they expire after 24 hours and permit password replacement only.")
			fmt.Fprintln(os.Stdout, "Username:", credentials.Username)
			fmt.Fprintln(os.Stdout, "Temporary password:", credentials.TemporaryPassword)
			fmt.Fprintln(os.Stdout, "Expires (UTC):", credentials.ExpiresAt)
			return nil
		case "init":
			pkg, e := a.Backup.InitializeRecovery(secret)
			if e != nil {
				return e
			}
			if e = writeExclusive(*out, pkg); e != nil {
				return e
			}
			_, e = a.Backup.Snapshot(parent)
			return e
		case "backup":
			id, e := a.Backup.Snapshot(parent)
			if e == nil {
				fmt.Println("Encrypted backup:", id)
			}
			return e
		case "export":
			return writeExport(parent, *out, a.Backup)
		case "serve":
			return serve(parent, a)
		}
		return fmt.Errorf("unsupported command")
	}
	isService, err := platform.IsWindowsService()
	if err != nil {
		return err
	}
	if isService {
		return platform.RunService(run)
	}
	if command == "serve" {
		if err = validateServeMode(cfg.Development, isService); err != nil {
			return err
		}
	}
	return run(ctx)
}

func validateServeMode(development, nativeService bool) error {
	if !development && !nativeService {
		return fmt.Errorf("production requires the installed native Windows service; foreground serving is available only with --dev")
	}
	return nil
}

func resumeTLS(ctx context.Context, cfg platform.Runtime, v *platform.Vault, origin string, extraSANs []string) error {
	dbPath := filepath.Join(cfg.DataDir, "clinic.db")
	readDB, err := sql.Open("sqlite", dbPath+"?mode=ro")
	if err != nil {
		return err
	}
	defer readDB.Close()
	var caBlob string
	err = readDB.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&caBlob)
	if err == nil {
		return platform.ValidateTLS(v, origin, caBlob)
	}
	if err != sql.ErrNoRows {
		return err
	}
	if !cfg.Development && !platform.IsAdministrator() {
		return fmt.Errorf("TLS resume repair requires an OS-elevated administrator")
	}
	for _, path := range []string{filepath.Join(cfg.DataDir, "installation.marker"), filepath.Join(v.StateDir(), "keys", "backup.key"), filepath.Join(v.StateDir(), "keys", "recovery.pkg"), filepath.Join(v.StateDir(), "keys", "recovery.tag")} {
		if _, err = os.Lstat(path); err == nil {
			return fmt.Errorf("TLS resume repair requires a fresh installation without clinic or recovery authority")
		} else if !os.IsNotExist(err) {
			return err
		}
	}
	var staff int
	if err = readDB.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE portal='staff'").Scan(&staff); err != nil {
		return err
	}
	if staff != 0 {
		return fmt.Errorf("TLS resume repair requires a fresh installation without staff accounts")
	}
	if err = readDB.Close(); err != nil {
		return err
	}
	material, err := platform.ResumeFreshTLS(v, origin, extraSANs)
	if err != nil {
		return err
	}
	db, err := store.Open(ctx, dbPath)
	if err != nil {
		return err
	}
	defer db.Close()
	_, err = core.New(db).Command(ctx, core.Actor{ID: "system:tls", Portal: "system"}, core.ID(), "tls-resume", "clinic", map[string]any{"caBlobKey": material.CAPrivateBlobKey, "fingerprint": material.Fingerprint}, func(tx *sql.Tx) (any, error) {
		_, err := tx.ExecContext(ctx, "INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?)", material.CAPrivateBlobKey, core.Now())
		return map[string]any{"fingerprint": material.Fingerprint}, err
	})
	return err
}

func readSecret() (string, error) {
	fmt.Fprintln(os.Stderr, "Supply the clinic-held recovery passphrase through standard input; it is not logged.")
	b, err := io.ReadAll(io.LimitReader(os.Stdin, 513))
	if err != nil {
		return "", err
	}
	if len(b) > 512 {
		return "", fmt.Errorf("recovery passphrase exceeds input limit")
	}
	return strings.TrimRight(string(b), "\r\n"), nil
}
func newOutputPath(path string) error {
	if _, err := os.Lstat(path); err == nil {
		return fmt.Errorf("output already exists; it will not be overwritten")
	} else if !os.IsNotExist(err) {
		return err
	}
	parent, err := os.Stat(filepath.Dir(path))
	if err != nil || !parent.IsDir() {
		return fmt.Errorf("output parent directory must already exist")
	}
	return nil
}
func writeExclusive(path string, data []byte) error {
	return atomicOutput(path, func(w io.Writer) error { _, err := w.Write(data); return err })
}
func writeExport(ctx context.Context, path string, b *platform.Backup) error {
	return atomicOutput(path, func(w io.Writer) error { return b.Export(ctx, w) })
}
func atomicOutput(path string, write func(io.Writer) error) error {
	if err := newOutputPath(path); err != nil {
		return err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return err
	}
	temp := path + "." + id.String() + ".pending"
	f, err := os.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer os.Remove(temp)
	err = write(f)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return platform.PublishExclusive(temp, path)
}
func serve(ctx context.Context, a *app.App) error {
	mode := "lan"
	if a.Config.Development {
		mode = "development"
	}
	servers := []*http.Server{}
	listeners := []net.Listener{}
	failures := make(chan error, 1)
	start := func(address, kind string, https bool) error {
		if address == "" {
			return nil
		}
		listener, err := net.Listen("tcp", address)
		if err != nil {
			return err
		}
		listener = platform.LimitClinicHTTPListener(listener)
		server := platform.NewClinicHTTPServer(a.Handler(kind))
		if https {
			config, e := a.TLSConfig()
			if e != nil {
				listener.Close()
				return e
			}
			server.TLSConfig = config
			listener = tls.NewListener(listener, server.TLSConfig)
		}
		servers = append(servers, server)
		listeners = append(listeners, listener)
		return nil
	}
	for _, item := range []struct {
		address, kind string
		https         bool
	}{{a.Config.Listen, mode, !a.Config.Development}} {
		if err := start(item.address, item.kind, item.https); err != nil {
			for _, l := range listeners {
				l.Close()
			}
			return err
		}
	}
	for i, server := range servers {
		listener := listeners[i]
		go func() { failures <- server.Serve(listener) }()
	}
	platform.NotifyServiceReady(ctx)
	go a.Background(ctx)
	// The internet listener and tunnel are managed from administration; their
	// failures are reported in health and never stop the clinic service.
	a.StartInternetAccess(ctx)
	slog.Info("PraxisRX listeners ready", "development", a.Config.Development, "version", app.Version)
	var err error
	select {
	case <-ctx.Done():
	case err = <-failures:
	}
	stopCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	for _, server := range servers {
		server.Shutdown(stopCtx)
	}
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}

// restoreDrill restores a portable export into a scratch directory, verifies
// it and deletes it, printing the report. With --config it also records the
// report in that clinic's protected state, where health measures RTO from it.
// It runs on a clean replacement computer without any clinic configuration.
func restoreDrill(archive, recovery, scratch, configFile string, development bool) error {
	if archive == "" || recovery == "" || scratch == "" {
		return fmt.Errorf("restore requires --archive, --recovery and --scratch for a drill")
	}
	var cfg *platform.Runtime
	if configFile != "" {
		loaded, err := platform.LoadRuntime(configFile)
		if err != nil {
			return err
		}
		if loaded.Development != development {
			return fmt.Errorf("development mode must match the recorded clinic configuration")
		}
		check := loaded
		check.DataDir = scratch
		if err = platform.CheckProtectedStorage(check); err != nil {
			return err
		}
		cfg = &loaded
	}
	pkg, err := os.ReadFile(recovery)
	if err != nil {
		return err
	}
	secret, err := readSecret()
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	report := platform.RunRestoreDrill(ctx, platform.RestoreDrillInput{Archive: archive, RecoveryPackage: pkg, Passphrase: secret, Scratch: scratch, Development: development})
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	if err = encoder.Encode(report); err != nil {
		return err
	}
	if cfg != nil {
		if err = platform.RecordRestoreDrill(cfg.EffectiveStateDir(), report); err != nil {
			return err
		}
	}
	if !report.Passed {
		return fmt.Errorf("restore drill failed: %s", report.Failure)
	}
	return nil
}
