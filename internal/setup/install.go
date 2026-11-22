package setup

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
)

type ServiceInfo struct {
	Exists     bool
	Executable string
	Config     string
	Running    bool
}
type Effects interface {
	CheckJournalOwnership(context.Context, Plan) error
	CheckPublicationPath(context.Context, Plan, string) error
	ProtectRecoveryPhrase(context.Context, Plan, []byte) ([]byte, error)
	UnprotectRecoveryPhrase(context.Context, Plan, []byte) ([]byte, error)
	ProtectRecoveryPhraseStage(context.Context, Plan, string) error
	CheckRecoveryPackagePath(context.Context, Plan, string) error
	ValidateRecoveryPhrase(context.Context, Plan, []byte, string) error
	Prepare(context.Context, Plan) error
	InspectService(context.Context) (ServiceInfo, error)
	RunServer(context.Context, Plan, []string, string) error
	TrustRoot(context.Context, Plan) (bool, error)
	RemoveRoot(context.Context, Plan) error
	EnsureLANAlias(context.Context, Plan) (bool, error)
	RemoveLANAlias(context.Context, Plan) error
	AddFirewall(context.Context, Plan) (bool, error)
	RemoveFirewall(context.Context, Plan) error
	Shortcuts(context.Context, Plan) ([]string, error)
	RemoveShortcut(context.Context, string) error
	WaitReady(context.Context, Plan) error
}
type Result struct {
	Origin              string `json:"origin"`
	RecoveryFile        string `json:"recoveryFile"`
	RootCertificateFile string `json:"rootCertificateFile"`
	ClientPackageFile   string `json:"clientPackageFile,omitempty"`
	BootstrapToken      string `json:"-"`
	RecoveryPassphrase  string `json:"-"`
	Existing            bool   `json:"existing"`
	Restored            bool   `json:"restored,omitempty"`
	ConvertedToLAN      bool   `json:"convertedToLAN,omitempty"`
}
type journal struct {
	Version            int               `json:"version"`
	Plan               Plan              `json:"plan"`
	ReleaseSHA256      string            `json:"releaseSHA256"`
	RecoveryBinding    string            `json:"recoveryBinding,omitempty"`
	ActiveUpdateID     string            `json:"activeUpdateID,omitempty"`
	Copied             bool              `json:"copied"`
	TLS                bool              `json:"tls"`
	Initialized        bool              `json:"initialized"`
	Installed          bool              `json:"installed"`
	Complete           bool              `json:"complete"`
	LocalPraxisRXAlias int               `json:"localPraxisRXAlias,omitempty"`
	Network            *hostNetworkState `json:"networkState,omitempty"`
	Restore            *restoreState     `json:"restore,omitempty"`
	LANConversion      *lanConversion    `json:"lanConversion,omitempty"`
}

func ExistingPlan(loc Locations) (Plan, bool, error) {
	path := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	if _, err := os.Lstat(path); os.IsNotExist(err) {
		return Plan{}, false, nil
	} else if err != nil {
		return Plan{}, false, err
	}
	if err := verifyJournalAuthority(path); err != nil {
		return Plan{}, false, err
	}
	j, err := readJournal(path)
	if os.IsNotExist(err) {
		return Plan{}, false, nil
	}
	if err != nil {
		return Plan{}, false, err
	}
	if err = j.Plan.Validate(); err != nil {
		return Plan{}, false, err
	}
	if !strings.EqualFold(j.Plan.AppDir, filepath.Join(loc.ProgramFiles, "PraxisRX")) || !strings.EqualFold(j.Plan.ConfigDir, filepath.Join(loc.ProgramData, "PraxisRX", "config")) {
		return Plan{}, false, errors.New("existing setup journal has unrelated authority paths")
	}
	p, err := effectiveJournalPlan(j)
	return p, err == nil, err
}

// Install retains data, keys and recovery on every failure. It only rolls back
// privileged side effects newly created by this attempt, permitting safe retry.
func Install(ctx context.Context, p Plan, payload []byte, secret string, fx Effects, progress func(string)) (result Result, err error) {
	return install(ctx, p, payload, secret, nil, fx, progress)
}

func install(ctx context.Context, p Plan, payload []byte, secret string, restore *RestoreRequest, fx Effects, progress func(string)) (result Result, err error) {
	providedSecret := secret
	generated := ""
	defer func() {
		if generated != "" && err != nil {
			if e := verifyGeneratedRecoveryPackage(context.WithoutCancel(ctx), p, fx, generated, false); e != nil {
				result.RecoveryPassphrase = ""
				err = errors.Join(err, errors.New("retained recovery package does not validate the generated phrase"))
			}
		}
		if err != nil {
			message := err.Error()
			for _, value := range []string{providedSecret, generated} {
				if value != "" {
					message = strings.ReplaceAll(message, value, "[private recovery phrase]")
				}
			}
			if message != err.Error() {
				err = errors.New(message)
			}
		}
	}()
	if err = p.Validate(); err != nil {
		return result, err
	}
	files, releaseHash, err := unpack(payload)
	if err != nil {
		return result, err
	}
	// Never normalize an attacker-owned parent before checking its journal.
	// A private inherited descriptor is the authority for safe resume.
	if _, e := os.Lstat(p.JournalFile); e == nil {
		if err = fx.CheckJournalOwnership(ctx, p); err != nil {
			return result, err
		}
	} else if !os.IsNotExist(e) {
		return result, e
	}
	service, err := fx.InspectService(ctx)
	if err != nil {
		return result, err
	}
	j, readErr := readJournal(p.JournalFile)
	fresh := os.IsNotExist(readErr)
	if readErr != nil && !fresh {
		return result, errors.New("existing installer journal cannot be authenticated as an owned installation")
	}
	if !fresh && j.ActiveUpdateID != "" {
		return result, ErrUpdatePending
	}
	if guard, ok := fx.(interface {
		CheckNoPendingUpdate(context.Context, Plan) error
	}); ok {
		if err = guard.CheckNoPendingUpdate(ctx, p); err != nil {
			return result, err
		}
	}
	if fresh {
		if service.Exists {
			return result, errors.New("a clinic service already exists without this installer's journal; existing clinical data is retained")
		}
		for _, dir := range []string{p.AppDir, p.ConfigDir, p.Runtime.StateDir, p.Runtime.DataDir, p.Runtime.BackupDir, filepath.Dir(p.RecoveryFile)} {
			if err = emptyDirectory(dir); err != nil {
				return result, err
			}
		}
		if secret != "" {
			if err = ValidatePassphrase(secret, secret); err != nil {
				return result, err
			}
		}
		j = journal{Version: 1, Plan: p, ReleaseSHA256: releaseHash}
		if restore != nil {
			j.Restore = &restoreState{}
		}
	} else {
		expected, e := effectiveJournalPlan(j)
		if e != nil {
			return result, e
		}
		if !reflect.DeepEqual(expected, p) {
			return result, errors.New("existing setup uses different folders or network settings; existing clinical data is retained")
		}
		if !strings.EqualFold(j.ReleaseSHA256, releaseHash) {
			return result, errors.New("a different release is already staged; use the protected backup-and-upgrade workflow")
		}
		if service.Exists && (!strings.EqualFold(service.Executable, p.Executable) || !strings.EqualFold(service.Config, p.ConfigFile)) {
			return result, errors.New("existing clinic service belongs to a different installation")
		}
		if restore != nil && j.Restore == nil {
			return result, ErrRestoreIdentity
		}
	}
	var restorePackage []byte
	if j.Restore != nil && !j.Restore.Complete {
		if j.Restore.Started {
			return result, ErrRestorePending
		}
		hash, pkg, e := checkRestoreInput(ctx, restore)
		if e != nil {
			return result, e
		}
		if j.Restore.ArchiveSHA256 != "" && j.Restore.ArchiveSHA256 != hash {
			return result, ErrRestoreIdentity
		}
		j.Restore.ArchiveSHA256, restorePackage = hash, pkg
		if service.Exists {
			return result, ErrRestorePending
		}
		for _, dir := range []string{p.Runtime.DataDir, p.Runtime.StateDir} {
			if err = emptyDirectory(dir); err != nil {
				return result, err
			}
		}
	}
	notify := func(message string) {
		if progress != nil {
			progress(message)
		}
	}
	notify("تجهيز مجلدات التثبيت الخاصة")
	if err = fx.Prepare(ctx, p); err != nil {
		return result, err
	}
	checkPublication := func(path string) error { return fx.CheckPublicationPath(context.WithoutCancel(ctx), p, path) }
	saveState := func() error { return saveJournalChecked(p.JournalFile, j, checkPublication) }
	publish := func(path string, data []byte) error { return publishOwnedChecked(path, data, checkPublication) }
	if !fresh {
		for _, dir := range []string{p.AppDir, p.ConfigDir} {
			if err = cleanTemporaryFiles(dir); err != nil {
				return result, err
			}
		}
	}
	for _, dir := range []string{p.Runtime.DataDir, p.Runtime.BackupDir, filepath.Dir(p.RecoveryFile)} {
		if err = os.MkdirAll(dir, 0700); err != nil {
			return result, err
		}
	}
	if fresh {
		if err = saveState(); err != nil {
			return result, err
		}
	}
	if j.LANConversion != nil {
		// An interrupted switch to clinic network mode is never continued
		// implicitly. Restore This computer only mode, then resume normally.
		notify("إعادة وضع «هذا الجهاز فقط» بعد تحويل لم يكتمل")
		if err = revertLANConversion(ctx, p, &j, fx, saveState, false); err != nil {
			return result, errors.Join(ErrLANConversionRevertIncomplete, err)
		}
		if service, err = fx.InspectService(ctx); err != nil {
			return result, err
		}
	}
	if err = prepareHostNetwork(ctx, p, &j, fx, saveState); err != nil {
		return result, err
	}
	if j.Restore == nil {
		if secret, generated, err = selectSetupRecoveryPhrase(ctx, p, j, secret, fx); err != nil {
			return result, err
		}
	}
	result.RecoveryPassphrase = generated
	if !j.Copied {
		notify("التحقق من ملفات الإصدار ونسخها")
		for _, name := range []string{"clinic-server.exe", "release.json", "third-party-notices.txt"} {
			if err = publish(filepath.Join(p.AppDir, name), files[name]); err != nil {
				return result, err
			}
		}
		cfg, _ := json.MarshalIndent(p.Runtime, "", "  ")
		if err = publish(p.ConfigFile, cfg); err != nil {
			return result, err
		}
		j.Copied = true
		if err = saveState(); err != nil {
			return result, err
		}
	} else {
		for _, path := range []string{p.Executable, p.ConfigFile} {
			if e := RejectReparse(path); e != nil {
				return result, e
			}
		}
		binary, e := os.ReadFile(p.Executable)
		if e != nil {
			return result, e
		}
		h := sha256.Sum256(binary)
		if !strings.EqualFold(hex.EncodeToString(h[:]), releaseHash) {
			return result, errors.New("installed release bytes differ from their installer journal")
		}
		cfg, e := os.ReadFile(p.ConfigFile)
		if e != nil {
			return result, e
		}
		var saved Runtime
		if json.Unmarshal(cfg, &saved) != nil || !ownedRuntimeMatches(j, p, saved) {
			return result, errors.New("runtime configuration differs from the owned installer journal")
		}
		if isLegacyLocalPlan(j.Plan) {
			if _, _, e := readOwnedLocalRuntime(ctx, j, p, fx); e != nil {
				return result, e
			}
		}
	}
	if j.Restore != nil && !j.Restore.Complete {
		notify("استعادة بيانات العيادة والتحقق من النسخة المشفرة")
		source, e := stageRestoreSource(ctx, p, restore.Archive, j.Restore.ArchiveSHA256, fx)
		if e != nil {
			return result, e
		}
		if err = publish(p.RecoveryFile, restorePackage); err != nil {
			return result, err
		}
		j.Restore.Started = true
		if err = saveState(); err != nil {
			return result, err
		}
		err = fx.RunServer(ctx, p, []string{"restore", "--config", p.ConfigFile, "--archive", source, "--recovery", p.RecoveryFile, "--destination", p.Runtime.DataDir}, secret)
		if err != nil {
			// Only a proved empty destination permits a normal retry. Ambiguous
			// publication never licenses replay or removal of retained files.
			if emptyDirectory(p.Runtime.DataDir) == nil && emptyDirectory(p.Runtime.StateDir) == nil {
				if e = removeRestoreSource(context.WithoutCancel(ctx), p, j.Restore.ArchiveSHA256, fx); e != nil {
					return result, errors.Join(ErrRestorePending, e)
				}
				j.Restore.Started = false
				j.Restore.ArchiveSHA256 = ""
				err = errors.Join(ErrRestoreArchive, saveState())
			} else {
				err = ErrRestorePending
			}
			return result, err
		}
		hash, e := restoreArchiveHash(ctx, source)
		if e != nil || hash != j.Restore.ArchiveSHA256 {
			return result, ErrRestorePending
		}
		j.Restore.Complete = true
		if err = saveState(); err != nil {
			return result, err
		}
	}
	if j.Restore != nil && j.Restore.Complete {
		if err = removeRestoreSource(ctx, p, j.Restore.ArchiveSHA256, fx); err != nil {
			return result, err
		}
	}
	createdService, createdRoot, createdFirewall, createdAlias := false, false, false, false
	changedNetwork := false
	var createdShortcuts []string
	defer func() {
		if err == nil {
			return
		}
		// A failed completion publication must not mark rollback as complete.
		j.Complete = false
		cleanup := context.WithoutCancel(ctx)
		var rollback []error
		for _, path := range createdShortcuts {
			if e := fx.RemoveShortcut(cleanup, path); e != nil {
				rollback = append(rollback, e)
			}
		}
		if createdService {
			if e := fx.RunServer(cleanup, p, []string{"stop"}, ""); e != nil {
				rollback = append(rollback, e)
			}
			if e := fx.RunServer(cleanup, p, []string{"uninstall"}, ""); e != nil {
				rollback = append(rollback, e)
			} else {
				j.Installed = false
			}
		}
		if createdFirewall {
			if e := fx.RemoveFirewall(cleanup, p); e != nil {
				rollback = append(rollback, e)
			}
		}
		if createdAlias {
			if e := fx.RemoveLANAlias(cleanup, p); e != nil {
				rollback = append(rollback, e)
			}
		}
		if createdRoot {
			if e := fx.RemoveRoot(cleanup, p); e != nil {
				rollback = append(rollback, e)
			}
		}
		if changedNetwork {
			if e := restoreHostNetwork(cleanup, p, &j, fx, saveState); e != nil {
				rollback = append(rollback, e)
			}
		}
		if e := saveState(); e != nil {
			rollback = append(rollback, e)
		}
		if len(rollback) > 0 {
			err = errors.Join(err, errors.New("partial setup retained; some rollback operations need retry"), errors.Join(rollback...))
		}
	}()
	if !j.TLS {
		notify("إنشاء اتصال HTTPS خاص بالعيادة")
		if j.Restore != nil {
			if err = fx.RunServer(ctx, p, []string{"tls-restore", "--resume", "--config", p.ConfigFile, "--san", strings.Join(p.SANs, ",")}, ""); err != nil {
				return result, err
			}
		} else if entries, e := os.ReadDir(filepath.Join(p.Runtime.StateDir, "tls")); e == nil && len(entries) > 0 {
			// A previous command may have completed before its journal update.
			// The CLI verifies established DB authority and can repair only a
			// fresh, owned partial publication with no clinical/recovery state.
			if err = fx.RunServer(ctx, p, []string{"tls-resume", "--config", p.ConfigFile, "--san", strings.Join(p.SANs, ",")}, ""); err != nil {
				return result, err
			}
		} else if e != nil && !os.IsNotExist(e) {
			return result, e
		} else {
			if err = fx.RunServer(ctx, p, []string{"tls", "--config", p.ConfigFile, "--san", strings.Join(p.SANs, ",")}, ""); err != nil {
				return result, err
			}
		}
		j.TLS = true
		if err = saveState(); err != nil {
			return result, err
		}
	}
	if !j.Initialized {
		notify("إنشاء حزمة الاسترداد وأول نسخة احتياطية مشفرة")
		if b, e := readSetupRecoveryPackage(ctx, p, fx); e == nil {
			if len(b) == 0 {
				return result, errors.New("retained recovery package is empty")
			}
			if err = publish(p.RecoveryFile, b); err != nil {
				return result, err
			}
			if err = fx.RunServer(ctx, p, []string{"backup", "--config", p.ConfigFile}, ""); err != nil {
				return result, err
			}
		} else if !os.IsNotExist(e) {
			return result, e
		} else {
			if j.Restore != nil {
				return result, errors.New("restored clinic is missing its recovery package; initialization is refused")
			}
			if err = fx.RunServer(ctx, p, []string{"init", "--config", p.ConfigFile, "--out", p.RecoveryFile}, secret); err != nil {
				return result, err
			}
		}
		j.Initialized = true
		if err = saveState(); err != nil {
			return result, err
		}
	}
	if !service.Exists {
		notify("تثبيت خدمة العيادة للتشغيل التلقائي")
		if err = fx.RunServer(ctx, p, []string{"install", "--config", p.ConfigFile}, ""); err != nil {
			// A CLI failure may occur after SCM creation. Only matching services
			// created in this attempt are eligible for rollback.
			if installed, e := fx.InspectService(ctx); e == nil && installed.Exists && strings.EqualFold(installed.Executable, p.Executable) && strings.EqualFold(installed.Config, p.ConfigFile) {
				createdService = true
			}
			return result, err
		}
		createdService = true
		j.Installed = true
		if err = saveState(); err != nil {
			return result, err
		}
	}
	notify("تثبيت شهادة العيادة العامة على هذا الجهاز")
	if createdRoot, err = fx.TrustRoot(ctx, p); err != nil {
		return result, err
	}
	if isLegacyLocalPlan(j.Plan) {
		var stopped bool
		p, stopped, err = migrateLocalPraxisRXAlias(ctx, j, &j, fx, service, saveState, notify)
		if stopped {
			service.Running = false
			defer func() {
				if err == nil {
					return
				}
				current, e := fx.InspectService(context.WithoutCancel(ctx))
				if e == nil && current.Exists && !current.Running && strings.EqualFold(current.Executable, p.Executable) && strings.EqualFold(current.Config, p.ConfigFile) {
					if e = fx.RunServer(context.WithoutCancel(ctx), p, []string{"start"}, ""); e != nil {
						err = errors.Join(err, errors.New("retained clinic service could not be restarted"), e)
					}
				}
			}()
		}
		if err != nil {
			return result, err
		}
	}
	if lanAliasApplies(p) {
		notify("تعريف اسم PraxisRX على هذا الكمبيوتر")
		if createdAlias, err = fx.EnsureLANAlias(ctx, p); err != nil {
			return result, err
		}
	}
	if p.LAN {
		if p.Network != nil {
			notify("تثبيت عنوان الشبكة المختارة والتحقق منه")
			changedNetwork, err = applyHostNetwork(ctx, p, &j, fx, saveState)
			if err != nil {
				return result, err
			}
		}
		notify("السماح لأجهزة الشبكة المحلية الخاصة بالاتصال")
		if createdFirewall, err = fx.AddFirewall(ctx, p); err != nil {
			return result, err
		}
	}
	if !service.Running {
		notify("بدء الخدمة والتحقق من الاتصال الآمن")
		if err = fx.RunServer(ctx, p, []string{"start"}, ""); err != nil {
			return result, err
		}
	}
	if err = fx.WaitReady(ctx, p); err != nil {
		return result, err
	}
	token, e := os.ReadFile(filepath.Join(p.Runtime.StateDir, "bootstrap.token"))
	if e != nil && !os.IsNotExist(e) {
		return result, e
	}
	if createdShortcuts, err = fx.Shortcuts(ctx, p); err != nil {
		return result, err
	}
	clientPackage := ""
	if p.LAN {
		if publisher, ok := fx.(ClientPackageEffects); ok {
			notify("تجهيز حزمة أجهزة العيادة الأخرى")
			if clientPackage, err = publisher.PublishClientPackage(ctx, p); err != nil {
				return result, err
			}
		}
	}
	// Final custody checks must fail inside the transaction, before completion,
	// so rollback observes the error and removes only this attempt's effects.
	if generated != "" {
		if err = verifyGeneratedRecoveryPackage(ctx, p, fx, generated, true); err != nil {
			result.RecoveryPassphrase = ""
			j.Complete = false
			return result, errors.New("retained recovery package does not validate the generated phrase")
		}
	}
	j.Installed = true
	j.Complete = true
	if err = saveState(); err != nil {
		return result, err
	}
	result = Result{Origin: DisplayOrigin(p.Runtime.LANOrigin), RecoveryFile: p.RecoveryFile, RootCertificateFile: filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt"), ClientPackageFile: clientPackage, BootstrapToken: strings.TrimSpace(string(token)), RecoveryPassphrase: generated, Existing: !fresh, Restored: j.Restore != nil}
	notify("اكتمل التثبيت. احتفظ بحزمة الاسترداد والعبارة السرية في مكانين منفصلين")
	return result, nil
}

func emptyDirectory(path string) error {
	entries, err := os.ReadDir(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if len(entries) > 0 {
		return fmt.Errorf("folder already contains files and is not owned by this installer: %s", path)
	}
	return nil
}
func cleanTemporaryFiles(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	pattern := regexp.MustCompile(`^\.setup-[0-9]+\.pending$`)
	for _, entry := range entries {
		if pattern.MatchString(entry.Name()) {
			if entry.IsDir() || entry.Type()&os.ModeSymlink != 0 {
				return errors.New("invalid retained installer staging file")
			}
			path := filepath.Join(dir, entry.Name())
			if err = RejectReparse(path); err != nil {
				return err
			}
			if err = os.Remove(path); err != nil {
				return err
			}
		}
	}
	return nil
}
func readJournal(path string) (journal, error) {
	var j journal
	if err := RejectReparse(path); err != nil {
		return j, err
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return j, err
	}
	if len(b) > 1<<20 || decodeUpdateJSON(b, &j, true) != nil || j.Version != 1 || !validUpdateHash(j.ReleaseSHA256) {
		return j, errors.New("invalid installer journal")
	}
	if (j.RecoveryBinding != "" && !validUpdateHash(j.RecoveryBinding)) || (j.ActiveUpdateID != "" && !validUpdateJournalID(j.ActiveUpdateID)) {
		return j, errors.New("invalid installer update authority")
	}
	if j.Restore != nil && ((j.Restore.ArchiveSHA256 != "" && !validUpdateHash(j.Restore.ArchiveSHA256)) || (j.Restore.Started && j.Restore.ArchiveSHA256 == "") || (j.Restore.Complete && !j.Restore.Started) || ((j.TLS || j.Initialized || j.Installed || j.Complete) && !j.Restore.Complete)) {
		return j, errors.New("invalid installer restoration authority")
	}
	if err := validateLANConversionJournal(j); err != nil {
		return j, err
	}
	if err := validateHostNetworkState(hostNetworkPlan(j), j.Network); err != nil {
		return j, err
	}
	if j.Complete && j.Plan.Network != nil && (j.Network == nil || j.Network.Phase != "applied") {
		return j, errors.New("completed host network has no applied original-state receipt")
	}
	return j, nil
}
func saveJournal(path string, j journal) error {
	return saveJournalChecked(path, j, nil)
}
func saveJournalChecked(path string, j journal, check func(string) error) error {
	b, err := json.MarshalIndent(j, "", "  ")
	if err != nil {
		return err
	}
	return atomicWrite(path, b, true, check)
}
func publishOwned(path string, b []byte) error {
	return publishOwnedChecked(path, b, nil)
}
func publishOwnedChecked(path string, b []byte, check func(string) error) error {
	if err := RejectReparse(path); err != nil {
		return err
	}
	if check != nil {
		if err := check(path); err != nil {
			return err
		}
	}
	old, err := os.ReadFile(path)
	if err == nil {
		if bytes.Equal(old, b) {
			return nil
		}
		return fmt.Errorf("refusing to overwrite retained installer file: %s", path)
	}
	if !os.IsNotExist(err) {
		return err
	}
	return atomicWrite(path, b, false, check)
}
func atomicWrite(path string, b []byte, replace bool, check func(string) error) error {
	if err := RejectReparse(path); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".setup-*.pending")
	if err != nil {
		return err
	}
	name := f.Name()
	defer os.Remove(name)
	if _, err = f.Write(b); err != nil {
		f.Close()
		return err
	}
	if err = f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return publishStage(name, path, replace, check)
}

func unpack(payload []byte) (map[string][]byte, string, error) {
	if len(payload) == 0 {
		return nil, "", errors.New("this development installer has no bundled release; use --plan or a packaged setup release")
	}
	r, err := zip.NewReader(bytes.NewReader(payload), int64(len(payload)))
	if err != nil {
		return nil, "", errors.New("embedded release archive is invalid")
	}
	limits := map[string]uint64{"clinic-server.exe": 256 << 20, "release.json": 1 << 20, "third-party-notices.txt": 8 << 20}
	files := map[string][]byte{}
	for _, f := range r.File {
		limit, ok := limits[f.Name]
		if !ok || f.FileInfo().IsDir() || f.Mode()&os.ModeSymlink != 0 || f.UncompressedSize64 > limit || files[f.Name] != nil {
			return nil, "", errors.New("embedded release contains unexpected, duplicate or oversized files")
		}
		reader, e := f.Open()
		if e != nil {
			return nil, "", e
		}
		b, e := io.ReadAll(io.LimitReader(reader, int64(limit)+1))
		closeErr := reader.Close()
		if e != nil {
			return nil, "", e
		}
		if closeErr != nil {
			return nil, "", closeErr
		}
		if uint64(len(b)) > limit {
			return nil, "", errors.New("embedded release exceeds its size limit")
		}
		files[f.Name] = b
	}
	if len(files) != 3 {
		return nil, "", errors.New("embedded release is incomplete")
	}
	var manifest struct {
		SHA256  string `json:"sha256"`
		Version string `json:"version"`
	}
	if json.Unmarshal(bytes.TrimPrefix(files["release.json"], []byte{0xef, 0xbb, 0xbf}), &manifest) != nil || manifest.Version == "" {
		return nil, "", errors.New("embedded release metadata is invalid")
	}
	h := sha256.Sum256(files["clinic-server.exe"])
	hash := hex.EncodeToString(h[:])
	if !strings.EqualFold(manifest.SHA256, hash) {
		return nil, "", errors.New("embedded clinic executable does not match its release SHA256")
	}
	return files, hash, nil
}
