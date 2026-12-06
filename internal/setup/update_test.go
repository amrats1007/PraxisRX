package setup

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestUpdateVersionOrdering(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want int
	}{
		{"PraxisRX 1.0.0", "PraxisRX 1.1.0", -1}, {"1.10.0", "1.9.0", 1},
		{"1.0.0-rc.2", "1.0.0-rc.10", -1}, {"1.0.0-alpha", "1.0.0", -1},
		{"1.0.0+build.1", "1.0.0+build.2", 0}, {"2.0.0", "1.99.99", 1},
	} {
		got, err := CompareUpdateVersions(c.a, c.b)
		if err != nil || got != c.want {
			t.Errorf("%s vs %s = %d, %v", c.a, c.b, got, err)
		}
	}
	for _, bad := range []string{"", "1.0", "01.0.0", "1.0.0-01", "1.0.0+", "1.0.0-alpha..1", "1.0.0 /unsafe", "test"} {
		if _, err := CompareUpdateVersions(bad, "1.0.0"); err == nil {
			t.Errorf("accepted invalid version %q", bad)
		}
	}
}

func updateTestReleases() (UpdateRelease, UpdateRelease) {
	a := UpdateRelease{Version: "PraxisRX 1.0.0", Architecture: "amd64", SHA256: strings.Repeat("a", 64), SchemaVersion: 1}
	b := UpdateRelease{Version: "PraxisRX 1.1.0", Architecture: "amd64", SHA256: strings.Repeat("b", 64), SchemaVersion: 1, MinSchemaVersion: 1, MaxSchemaVersion: 1, UpdateProtocol: 1}
	return a, b
}

func TestUpdateEligibilityRejectsUnsafeSubstitutions(t *testing.T) {
	source, target := updateTestReleases()
	if action, err := updateEligibility(source, target, true); err != nil || action != UpdateAvailable {
		t.Fatalf("valid update: %s %v", action, err)
	}
	if action, err := updateEligibility(source, source, true); err != nil || action != UpdateOpen {
		t.Fatalf("installed source: %s %v", action, err)
	}
	for _, c := range []struct {
		name     string
		edit     func(*UpdateRelease)
		complete bool
	}{
		{"same-number-different-bytes", func(r *UpdateRelease) { r.Version = source.Version }, true},
		{"downgrade", func(r *UpdateRelease) { r.Version = "PraxisRX 0.9.0" }, true},
		{"different-architecture", func(r *UpdateRelease) { r.Architecture = "386" }, true},
		{"unsupported-protocol", func(r *UpdateRelease) { r.UpdateProtocol = 2 }, true},
		{"source-below-target-minimum", func(r *UpdateRelease) { r.SchemaVersion, r.MinSchemaVersion, r.MaxSchemaVersion = 3, 2, 3 }, true},
		{"missing-schema-range", func(r *UpdateRelease) { r.SchemaVersion, r.MinSchemaVersion, r.MaxSchemaVersion = 0, 0, 0 }, true},
		{"maximum-differs-from-schema", func(r *UpdateRelease) { r.SchemaVersion, r.MaxSchemaVersion = 2, 3 }, true},
		{"minimum-above-schema", func(r *UpdateRelease) { r.MinSchemaVersion = 2 }, true},
		{"missing-hash", func(r *UpdateRelease) { r.SHA256 = "" }, true},
		{"incomplete-original", func(r *UpdateRelease) {}, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			changed := target
			c.edit(&changed)
			if _, err := updateEligibility(source, changed, c.complete); err == nil {
				t.Fatal("unsafe update accepted")
			}
		})
	}
}

// A target that migrates the installed schema forward is an ordinary update;
// the target refuses only a source outside its supported range.
func TestUpdateEligibilityAcceptsForwardSchemaMigration(t *testing.T) {
	source, target := updateTestReleases()
	target.SchemaVersion, target.MinSchemaVersion, target.MaxSchemaVersion = 2, 1, 2
	if action, err := updateEligibility(source, target, true); err != nil || action != UpdateAvailable {
		t.Fatalf("schema 1 to 2 update: %s %v", action, err)
	}
	source.SchemaVersion = 3
	if _, err := updateEligibility(source, target, true); err == nil {
		t.Fatal("target accepted an installed database newer than it writes")
	}
}

func TestUpdateEligibilityAcceptsOnlyNewerBuildOfSameVersion(t *testing.T) {
	source, target := updateTestReleases()
	source.BuiltAt = "2026-11-17T14:39:13.6444365Z"
	target.Version = source.Version
	for _, c := range []struct {
		name, built string
		want        bool
	}{
		{"newer build", "2026-11-21T09:00:00.0000000Z", true},
		{"one tick newer", "2026-11-17T14:39:13.6444366Z", true},
		{"same build time", source.BuiltAt, false},
		{"older build", "2026-11-10T08:00:00Z", false},
		{"undated build", "", false},
		{"unreadable build time", "21/11/2026", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			candidate := target
			candidate.BuiltAt = c.built
			action, err := updateEligibility(source, candidate, true)
			if got := err == nil && action == UpdateAvailable; got != c.want {
				t.Fatalf("eligibility = %s %v, want update %v", action, err, c.want)
			}
			if UpdateTargetIsNewer(source, candidate) != c.want {
				t.Fatal("installer screen disagrees with eligibility")
			}
		})
	}
	undatedSource := source
	undatedSource.BuiltAt = ""
	newer := target
	newer.BuiltAt = "2026-11-21T09:00:00Z"
	if _, err := updateEligibility(undatedSource, newer, true); err == nil {
		t.Fatal("an installed release without a build time cannot be proven older")
	}
	identical := source
	if action, err := updateEligibility(source, identical, true); err != nil || action != UpdateOpen {
		t.Fatalf("identical installed build: %s %v", action, err)
	}
	// Other safety checks still apply to a newer same-version build.
	wrongArchitecture := newer
	wrongArchitecture.Architecture = "386"
	if _, err := updateEligibility(source, wrongArchitecture, true); err == nil {
		t.Fatal("architecture change accepted")
	}
}

type updateTestEffects struct {
	disk     updateManifest
	calls    []string
	fail     string
	failSave string
	closed   bool
}

func newUpdateTestProposal(t *testing.T) (*UpdateProposal, *updateTestEffects) {
	t.Helper()
	plan := testPlan(t)
	a, b := updateTestReleases()
	m := updateManifest{Version: 1, ID: "01234567-89ab-4cde-8fab-0123456789ab", Plan: plan, Source: a, Target: b,
		Intent: map[string]bool{}, Done: map[string]bool{}, BackupArchive: filepath.Join(plan.Runtime.BackupDir, "updates", "01234567-89ab-4cde-8fab-0123456789ab", "pre-update.zip")}
	f := &updateTestEffects{disk: m}
	deps := updateDependencies{
		verify: func(ctx context.Context, _ *updateManifest) error { return ctx.Err() },
		save: func(ctx context.Context, state *updateManifest) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			if state.Phase == f.failSave {
				return errors.New("synthetic durable save failure")
			}
			raw, _ := json.Marshal(state)
			return json.Unmarshal(raw, &f.disk)
		},
		step: func(ctx context.Context, state *updateManifest, step string) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			if !f.disk.Intent[step] {
				t.Fatalf("%s mutated before durable intent", step)
			}
			if step == "finish" && !f.disk.CommitDurable {
				t.Fatal("released target before durable commit")
			}
			if step == "restore-service-state" && !f.disk.RollbackCommitted {
				t.Fatal("started legacy source before durable rollback commit")
			}
			f.calls = append(f.calls, step)
			if step == f.fail {
				return errors.New("synthetic step failure: " + step)
			}
			return nil
		},
		close: func() { f.closed = true },
	}
	return newUpdateProposal(m, deps), f
}

func TestUpdateSuccessOrdersDurableEffects(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	result, err := p.Apply(context.Background(), nil)
	if err != nil || !result.Updated || result.RolledBack || result.Version != "PraxisRX 1.1.0" {
		t.Fatalf("result %+v: %v", result, err)
	}
	want := []string{"stage", "freeze-stop", "export-checkpoint", "maintenance", "publish", "start-verify", "commit", "finish"}
	if !reflect.DeepEqual(f.calls, want) {
		t.Fatalf("effects %v", f.calls)
	}
	if !f.disk.CommitDurable || f.disk.RollbackCommitted {
		t.Fatal("wrong committed state")
	}
	p.Close()
	if !f.closed {
		t.Fatal("native custody retained after close")
	}
}

func TestUpdateBackupFailureNeverPublishes(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.fail = "export-checkpoint"
	result, err := p.Apply(context.Background(), nil)
	if err == nil || !result.RolledBack || result.Updated {
		t.Fatalf("unexpected backup failure %+v %v", result, err)
	}
	for _, step := range f.calls {
		if step == "publish" || step == "start-verify" || step == "rollback-data" {
			t.Fatalf("unsafe effect after backup failure: %s", step)
		}
	}
	if !f.disk.RollbackCommitted {
		t.Fatal("source restart lacks rollback boundary")
	}
}

func TestUpdateAttemptedTargetStartAlwaysRestoresData(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.fail = "start-verify"
	result, err := p.Apply(context.Background(), nil)
	if err == nil || !result.RolledBack || result.Version != "PraxisRX 1.0.0" {
		t.Fatalf("rollback result %+v %v", result, err)
	}
	restore, start := -1, -1
	for i, step := range f.calls {
		if step == "rollback-data" {
			restore = i
		}
		if step == "restore-service-state" {
			start = i
		}
	}
	if restore < 0 || start <= restore || !f.disk.RollbackCommitted {
		t.Fatalf("unsafe rollback sequence: %v", f.calls)
	}
}

func TestUpdatePostCommitFailureAndRetryNeverRestore(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.fail = "finish"
	result, err := p.Apply(context.Background(), nil)
	if err == nil || !result.Pending || result.RolledBack || !f.disk.CommitDurable {
		t.Fatalf("postcommit result %+v %v", result, err)
	}
	for _, step := range f.calls {
		if strings.HasPrefix(step, "rollback-") {
			t.Fatal("restored after commit")
		}
	}
	f.calls = nil
	f.fail = ""
	retry := newUpdateProposal(f.disk, p.deps)
	result, err = retry.Apply(context.Background(), nil)
	if err != nil || !result.Updated || !reflect.DeepEqual(f.calls, []string{"finish"}) {
		t.Fatalf("unsafe retry %+v %v: %v", result, err, f.calls)
	}
}

func TestUpdateCommittedRollbackRetryCannotEraseNewRecords(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.fail = "start-verify"
	// Make old-service restart fail only after rollback has been committed.
	original := p.deps.step
	p.deps.step = func(ctx context.Context, state *updateManifest, step string) error {
		if step == "restore-service-state" {
			f.fail = step
		}
		return original(ctx, state, step)
	}
	result, err := p.Apply(context.Background(), nil)
	if err == nil || !result.Pending || !f.disk.RollbackCommitted {
		t.Fatalf("rollback startup failure %+v %v", result, err)
	}
	if !reflect.DeepEqual(result.Remaining, []string{"restore-service-state", "rollback-finish"}) {
		t.Fatalf("rollback result displayed unrelated forward steps: %v", result.Remaining)
	}
	f.calls = nil
	f.fail = ""
	deps := p.deps
	deps.step = original
	retry := newUpdateProposal(f.disk, deps)
	result, err = retry.Apply(context.Background(), nil)
	if err != nil || !result.RolledBack || !reflect.DeepEqual(f.calls, []string{"restore-service-state", "rollback-finish"}) {
		t.Fatalf("rollback retry erased data: %+v %v %v", result, err, f.calls)
	}
}

func TestUpdateIntentSaveFailureHasNoEffect(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.failSave = "stage"
	_, err := p.Apply(context.Background(), nil)
	if err == nil || len(f.calls) != 0 {
		t.Fatalf("unsaved intent mutated host: %v %v", err, f.calls)
	}
}

func TestUpdateStageFailureReleasesUnchangedSource(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.fail = "stage"
	result, err := p.Apply(context.Background(), nil)
	if err == nil || !result.RolledBack || result.Pending || !f.disk.RollbackCommitted {
		t.Fatalf("unchanged source remained blocked after staging failure: %+v %v", result, err)
	}
	for _, step := range f.calls {
		if step == "freeze-stop" || step == "publish" || step == "start-verify" || step == "rollback-data" {
			t.Fatalf("pre-freeze failure changed live source: %s", step)
		}
	}
}

func TestUpdateInitialPersistenceFailureRetainsUncertainIntent(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	f.failSave = "stage"
	result, err := p.Apply(context.Background(), nil)
	if err == nil || !result.Pending || !p.manifest.Intent["stage"] || len(f.calls) != 0 {
		t.Fatalf("lost possibly persisted stage intent: %+v %v %v", result, err, f.calls)
	}
}

func TestUpdateCancellationBeforeApplyRetainsHost(t *testing.T) {
	p, f := newUpdateTestProposal(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if result, err := p.Apply(ctx, nil); !errors.Is(err, context.Canceled) || len(f.calls) != 0 || result.Pending {
		t.Fatalf("cancel mutated host: %v %v", err, f.calls)
	}
}

func TestRecoveryBindingSurvivesCurrentReleaseChange(t *testing.T) {
	j := journal{Version: 1, Plan: testPlan(t), ReleaseSHA256: strings.Repeat("a", 64)}
	old := recoveryPhraseBinding(j)
	j.RecoveryBinding = old
	j.ReleaseSHA256 = strings.Repeat("b", 64)
	if got := recoveryPhraseBinding(j); got != old {
		t.Fatal("update invalidated original saved recovery phrase")
	}
}

func TestUpdateSummaryDoesNotShareRetainedPlan(t *testing.T) {
	p, _ := newUpdateTestProposal(t)
	s := p.Summary()
	s.Plan.SANs[0] = "changed-by-ui"
	if p.Summary().Plan.SANs[0] == "changed-by-ui" {
		t.Fatal("UI summary altered private retained plan")
	}
}

func TestInstallRefusesPendingUpdateBeforeAnyServerEffect(t *testing.T) {
	p := testPlan(t)
	payload := testPayload(t)
	first := &testEffects{}
	if _, err := Install(context.Background(), p, payload, "clinic recovery phrase for tests", first, nil); err != nil {
		t.Fatal(err)
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	j.ActiveUpdateID = "01234567-89ab-4cde-8fab-0123456789ab"
	if err = saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	f := &testEffects{service: first.service}
	if _, err = Install(context.Background(), p, payload, "", f, nil); !errors.Is(err, ErrUpdatePending) {
		t.Fatalf("pending update accepted: %v", err)
	}
	if len(f.commands) != 0 || f.prepared {
		t.Fatal("ordinary setup changed pending update")
	}
}

func TestUpdateJournalAuthorityRejectsAmbiguousOrInvalidFields(t *testing.T) {
	p := testPlan(t)
	if err := os.MkdirAll(p.ConfigDir, 0700); err != nil {
		t.Fatal(err)
	}
	j := journal{Version: 1, Plan: p, ReleaseSHA256: strings.Repeat("a", 64)}
	for _, c := range []struct {
		name   string
		edit   func(*journal)
		suffix string
	}{
		{"invalid-binding", func(j *journal) { j.RecoveryBinding = "foreign" }, ""},
		{"invalid-update-id", func(j *journal) { j.ActiveUpdateID = "../other" }, ""},
		{"duplicate-digest", func(*journal) {}, `,"releaseSHA256":"` + strings.Repeat("b", 64) + `"`},
	} {
		t.Run(c.name, func(t *testing.T) {
			changed := j
			c.edit(&changed)
			raw, _ := json.Marshal(changed)
			if c.suffix != "" {
				raw = append(raw[:len(raw)-1], []byte(c.suffix+"}")...)
			}
			if err := os.WriteFile(p.JournalFile, raw, 0600); err != nil {
				t.Fatal(err)
			}
			if _, err := readJournal(p.JournalFile); err == nil {
				t.Fatal("invalid update authority accepted")
			}
		})
	}
}
