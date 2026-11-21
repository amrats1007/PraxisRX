package setup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"sync"
	"time"
)

type UpdateAction string

const (
	UpdateAvailable UpdateAction = "update"
	UpdateOpen      UpdateAction = "open"
	UpdateResume    UpdateAction = "resume-update"
	UpdateBlocked   UpdateAction = "blocked"
)

var ErrUpdateUnavailable = errors.New("no authenticated completed clinic installation is available for update")
var ErrUpdatePending = errors.New("an offline clinic update is pending; resume its authenticated installer before other setup actions")

type UpdateRelease struct {
	Version          string `json:"version"`
	Architecture     string `json:"architecture"`
	SHA256           string `json:"sha256"`
	SchemaVersion    int    `json:"schemaVersion,omitempty"`
	MinSchemaVersion int    `json:"minSchemaVersion,omitempty"`
	MaxSchemaVersion int    `json:"maxSchemaVersion,omitempty"`
	UpdateProtocol   int    `json:"updateProtocol,omitempty"`
	// BuiltAt orders rebuilds that keep the product version (release.json).
	BuiltAt string `json:"builtAt,omitempty"`
}

type UpdateSummary struct {
	Plan                                      Plan
	Action                                    UpdateAction
	Installed, Target                         UpdateRelease
	Origin, DataDir, BackupDir, BackupArchive string
	Running                                   bool
	RollingBack                               bool
	Reason                                    string
}

type UpdateResult struct {
	Updated, RolledBack, Pending   bool
	Version, Origin, BackupArchive string
	Running                        bool
	Completed, Remaining           []string
}

// updateManifest is private transaction authority. Original control bytes and
// native identities are retained independently of the mutable current release.
// Never put plaintext recovery phrases or unwrapped keys in this record.
type updateManifest struct {
	Version           int                                 `json:"version"`
	ID                string                              `json:"id"`
	Plan              Plan                                `json:"plan"`
	Source            UpdateRelease                       `json:"source"`
	Target            UpdateRelease                       `json:"target"`
	TargetVersion     string                              `json:"targetVersion"`
	TargetSHA256      string                              `json:"targetSHA256"`
	Phase             string                              `json:"phase"`
	Token             string                              `json:"token"`
	OriginalJournal   []byte                              `json:"originalJournal"`
	OriginalRuntime   []byte                              `json:"originalRuntime"`
	OriginalRelease   []byte                              `json:"originalRelease"`
	RecoveryBinding   string                              `json:"recoveryBinding"`
	ControlHashes     map[string]string                   `json:"controlHashes"`
	Entries           []platform.UninstallEntry           `json:"entries"`
	Services          map[string]uninstallServiceEvidence `json:"services"`
	Objects           map[string]platform.UninstallEntry  `json:"objects"`
	Hashes            map[string]string                   `json:"hashes"`
	StageDir          string                              `json:"stageDir"`
	StateCheckpoint   string                              `json:"stateCheckpoint"`
	BackupArchive     string                              `json:"backupArchive"`
	ArchiveSHA256     string                              `json:"archiveSHA256,omitempty"`
	RestoreDir        string                              `json:"restoreDir"`
	RestoreStage      string                              `json:"restoreStage,omitempty"`
	FailedDataDir     string                              `json:"failedDataDir"`
	Intent            map[string]bool                     `json:"intent"`
	Done              map[string]bool                     `json:"done"`
	RollingBack       bool                                `json:"rollingBack,omitempty"`
	CommitDurable     bool                                `json:"commitDurable,omitempty"`
	RollbackCommitted bool                                `json:"rollbackCommitted,omitempty"`
}

type updateDependencies struct {
	verify func(context.Context, *updateManifest) error
	save   func(context.Context, *updateManifest) error
	step   func(context.Context, *updateManifest, string) error
	close  func()
}

type UpdateProposal struct {
	mu           sync.Mutex
	manifest     updateManifest
	deps         updateDependencies
	closed, used bool
}

func newUpdateProposal(m updateManifest, deps updateDependencies) *UpdateProposal {
	if m.Intent == nil {
		m.Intent = map[string]bool{}
	}
	if m.Done == nil {
		m.Done = map[string]bool{}
	}
	return &UpdateProposal{manifest: m, deps: deps}
}

func (p *UpdateProposal) Summary() UpdateSummary {
	p.mu.Lock()
	defer p.mu.Unlock()
	m := p.manifest
	action := UpdateAvailable
	if len(m.Intent) != 0 {
		action = UpdateResume
	}
	var plan Plan
	raw, _ := json.Marshal(m.Plan)
	_ = json.Unmarshal(raw, &plan)
	return UpdateSummary{Plan: plan, Action: action, Installed: m.Source, Target: m.Target, Origin: m.Plan.Runtime.LANOrigin,
		DataDir: m.Plan.Runtime.DataDir, BackupDir: m.Plan.Runtime.BackupDir, BackupArchive: m.BackupArchive,
		Running: m.Services["PraxisRX"].Running, RollingBack: m.RollingBack || m.RollbackCommitted}
}

func (p *UpdateProposal) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.closed && p.deps.close != nil {
		p.deps.close()
	}
	p.closed = true
}

func (p *UpdateProposal) result() UpdateResult {
	m := &p.manifest
	r := UpdateResult{Version: m.Source.Version, Origin: m.Plan.Runtime.LANOrigin, BackupArchive: m.BackupArchive,
		Running: m.Services["PraxisRX"].Running, Pending: len(m.Intent) != 0 || len(m.Done) != 0}
	if m.CommitDurable {
		r.Version = m.Target.Version
	}
	steps := updateForwardSteps
	if m.RollingBack || m.RollbackCommitted {
		steps = updateRollbackSteps(m)
	}
	for _, step := range steps {
		if m.Done[step] {
			r.Completed = append(r.Completed, step)
		} else {
			r.Remaining = append(r.Remaining, step)
		}
	}
	return r
}

var updateForwardSteps = []string{"stage", "freeze-stop", "export-checkpoint", "maintenance", "publish", "start-verify", "commit", "finish"}

func updateRollbackSteps(m *updateManifest) []string {
	steps := []string{"rollback-stop", "rollback-files"}
	if m.Intent["start-verify"] {
		steps = append(steps, "rollback-data")
	}
	return append(steps, "rollback-commit", "restore-service-state", "rollback-finish")
}

type updateIntentPersistenceError struct{ error }

func (e updateIntentPersistenceError) Unwrap() error { return e.error }

func (p *UpdateProposal) runStep(ctx context.Context, step string, progress func(string)) error {
	m := &p.manifest
	if m.Done[step] {
		return nil
	}
	if err := p.deps.verify(ctx, m); err != nil {
		return err
	}
	if m.Phase != "released" {
		m.Phase = step
	}
	m.Intent[step] = true
	if err := p.deps.save(ctx, m); err != nil {
		// Persistence can fail after one of the receipt/projection/journal writes.
		// Retain the uncertain intent, and never run its effect without success.
		return updateIntentPersistenceError{err}
	}
	if progress != nil {
		progress(updateStepText(step))
	}
	if err := p.deps.step(ctx, m, step); err != nil {
		return err
	}
	// These flags precede any release/start effect. A failed save here leaves an
	// uncertain commit pending, never causes a destructive automatic rollback.
	if step == "commit" {
		m.CommitDurable = true
	}
	if step == "rollback-commit" {
		m.RollbackCommitted = true
	}
	m.Done[step] = true
	return p.deps.save(ctx, m)
}

// Apply is the only mutation boundary. Native inspection/custody, Apply and
// Close belong to the same worker OS thread; the UI consumes copied summaries.
func (p *UpdateProposal) Apply(ctx context.Context, progress func(string)) (UpdateResult, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	result := p.result()
	if p.closed || p.used || p.deps.verify == nil || p.deps.save == nil || p.deps.step == nil {
		return result, errors.New("update proposal is unavailable; inspect again")
	}
	if err := ctx.Err(); err != nil {
		return result, err
	}
	p.used = true
	if p.manifest.CommitDurable && p.manifest.RollbackCommitted {
		return result, errors.New("update has conflicting durable commit boundaries")
	}
	if p.manifest.RollingBack || p.manifest.RollbackCommitted {
		return p.rollback(ctx, progress)
	}
	for _, step := range updateForwardSteps {
		if p.manifest.CommitDurable && step != "finish" {
			continue
		}
		if err := p.runStep(ctx, step, progress); err != nil {
			result = p.result()
			if p.manifest.CommitDurable {
				return result, fmt.Errorf("update committed; completion requires retry: %w", err)
			}
			var persistence updateIntentPersistenceError
			if len(p.manifest.Intent) == 0 || !p.manifest.Intent["freeze-stop"] && errors.As(err, &persistence) {
				return result, err
			}
			cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Minute)
			defer cancel()
			rolledBack, rollbackErr := p.rollback(cleanup, progress)
			return rolledBack, errors.Join(err, rollbackErr)
		}
	}
	result = p.result()
	result.Updated = true
	result.Pending = false
	result.Remaining = nil
	return result, nil
}

func (p *UpdateProposal) rollback(ctx context.Context, progress func(string)) (UpdateResult, error) {
	m := &p.manifest
	if m.CommitDurable {
		return p.result(), errors.New("committed update cannot automatically restore an earlier checkpoint")
	}
	m.RollingBack = true
	steps := updateRollbackSteps(m)
	for _, step := range steps {
		if m.RollbackCommitted && step != "restore-service-state" && step != "rollback-finish" {
			continue
		}
		if err := p.runStep(ctx, step, progress); err != nil {
			return p.result(), fmt.Errorf("update rollback requires retry at %s: %w", step, err)
		}
	}
	result := p.result()
	result.RolledBack = true
	result.Pending = false
	result.Remaining = nil
	return result, nil
}

func updateStepText(step string) string {
	texts := map[string]string{
		"stage": "التحقق من ملفات التحديث وتجهيزها", "freeze-stop": "إيقاف العيادة مؤقتًا للتحديث",
		"export-checkpoint": "إنشاء نسخة احتياطية مشفرة والتحقق منها", "maintenance": "حماية العيادة أثناء التحديث",
		"publish": "تثبيت ملفات الإصدار الجديد", "start-verify": "التحقق من جاهزية الإصدار الجديد",
		"commit": "تسجيل الإصدار الجديد", "finish": "إتمام التحديث وإعادة حالة التشغيل",
		"rollback-stop": "إيقاف الإصدار غير المكتمل", "rollback-files": "إعادة ملفات الإصدار السابق",
		"rollback-data": "استعادة نقطة البيانات الأصلية", "rollback-commit": "تثبيت استرجاع الإصدار السابق",
		"restore-service-state": "إعادة حالة تشغيل العيادة السابقة", "rollback-finish": "إتمام استرجاع الإصدار السابق",
	}
	return texts[step]
}
