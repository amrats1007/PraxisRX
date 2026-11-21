//go:build windows

package main

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
	"runtime"
	"strings"
	"sync"
	"testing"
)

func updateTestSummary() setup.UpdateSummary {
	return setup.UpdateSummary{Plan: setup.Plan{AppDir: `C:\Apps\PraxisRX`, SANs: []string{"clinic"}, Network: &setup.NetworkPlan{DNS: []string{"192.168.1.1"}}}, Action: setup.UpdateAvailable, Installed: setup.UpdateRelease{Version: "PraxisRX 1.0.0", SHA256: strings.Repeat("a", 64)}, Target: setup.UpdateRelease{Version: "PraxisRX 1.1.0", SHA256: strings.Repeat("b", 64)}, DataDir: `D:\Clinic`, BackupDir: `E:\Backups`, BackupArchive: `E:\Backups\updates\id\pre-update.zip`, Origin: "https://PraxisRX:8443", Running: true}
}

type updateThreadProposal struct {
	mu              sync.Mutex
	threads         []uintptr
	summary         setup.UpdateSummary
	applied, closed bool
}

func (p *updateThreadProposal) record() { p.threads = append(p.threads, startupRepairCurrentThread()) }
func (p *updateThreadProposal) Summary() setup.UpdateSummary {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.record()
	return p.summary
}
func (p *updateThreadProposal) Apply(ctx context.Context, progress func(string)) (setup.UpdateResult, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.record()
	p.applied = true
	progress("تثبيت ملفات الإصدار الجديد")
	return setup.UpdateResult{Updated: true, Running: true, Version: p.summary.Target.Version, Completed: []string{"finish"}}, nil
}
func (p *updateThreadProposal) Close() { p.mu.Lock(); defer p.mu.Unlock(); p.record(); p.closed = true }
func TestUpdateWorkerOwnsNativeThreadAndDeepCopiesPlan(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ui := startupRepairCurrentThread()
	p := &updateThreadProposal{summary: updateTestSummary()}
	session, err := newUpdateSession(context.Background(), setup.Locations{}, nil, func(context.Context, setup.Locations, []byte) (updateNativeProposal, error) {
		p.mu.Lock()
		p.record()
		p.mu.Unlock()
		return p, nil
	}, func(_ uninstallPresentation, start func() updateExecution) (setup.UpdateResult, error) {
		x := start()
		r := <-x.result
		return r.result, r.err
	}, uninstallPresentation{})
	if err != nil {
		t.Fatal(err)
	}
	copy := session.Summary()
	copy.Plan.SANs[0] = "foreign"
	copy.Plan.Network.DNS[0] = "foreign"
	if session.Summary().Plan.SANs[0] != "clinic" || session.Summary().Plan.Network.DNS[0] != "192.168.1.1" {
		t.Fatal("copied plan aliased")
	}
	result, err := session.Apply(context.Background())
	session.Close()
	if err != nil || !result.Updated {
		t.Fatal(err)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.applied || !p.closed || len(p.threads) != 4 || p.threads[0] == ui {
		t.Fatalf("custody %v", p.threads)
	}
	for _, thread := range p.threads {
		if thread != p.threads[0] {
			t.Fatalf("thread changed %v", p.threads)
		}
	}
}
func TestUpdateWorkerCancellationBeforeApplyHasZeroEffects(t *testing.T) {
	for _, cancelled := range []bool{false, true} {
		p := &updateThreadProposal{summary: updateTestSummary()}
		ctx, cancel := context.WithCancel(context.Background())
		s, err := newUpdateSession(context.Background(), setup.Locations{}, nil, func(context.Context, setup.Locations, []byte) (updateNativeProposal, error) { return p, nil }, func(_ uninstallPresentation, start func() updateExecution) (setup.UpdateResult, error) {
			if !cancelled {
				return setup.UpdateResult{}, errors.New("synthetic UI failed")
			}
			x := start()
			r := <-x.result
			return r.result, r.err
		}, uninstallPresentation{})
		if err != nil {
			t.Fatal(err)
		}
		if cancelled {
			cancel()
		}
		_, err = s.Apply(ctx)
		s.Close()
		cancel()
		if err == nil || p.applied || !p.closed {
			t.Fatal("canceled UI applied or leaked")
		}
	}
}
func TestUpdateStartupRoutesPendingBeforePermissionRepair(t *testing.T) {
	for _, tc := range []struct {
		name                   string
		summary                setup.UpdateSummary
		inspectErr, errorCheck error
		ordinary               bool
	}{{"resume", updateTestSummary(), nil, nil, false}, {"unavailable", setup.UpdateSummary{}, setup.ErrUpdateUnavailable, nil, true}, {"pending untrusted", setup.UpdateSummary{}, setup.ErrUpdatePending, nil, false}, {"pending guard", setup.UpdateSummary{}, setup.ErrUpdateUnavailable, setup.ErrUpdatePending, true}} {
		t.Run(tc.name, func(t *testing.T) {
			s := tc.summary
			if tc.name == "resume" {
				s.Action = setup.UpdateResume
			}
			readCalled, verifyCalled := false, false
			result, err := readUpdateStartup(context.Background(), setup.Locations{}, nil, updateStartupOperations{inspect: func(context.Context, setup.Locations, []byte) (setup.UpdateSummary, error) { return s, tc.inspectErr }, read: func(setup.Locations) (setup.Plan, bool, error) {
				readCalled = true
				return setup.Plan{AppDir: "existing"}, true, nil
			}, check: func(context.Context, setup.Plan) error { return tc.errorCheck }, verify: func(setup.Plan) error { verifyCalled = true; return nil }})
			if readCalled != tc.ordinary {
				t.Fatal("startup routing order")
			}
			if errors.Is(tc.inspectErr, setup.ErrUpdatePending) || errors.Is(tc.errorCheck, setup.ErrUpdatePending) {
				if err == nil || verifyCalled {
					t.Fatal("pending allowed repair")
				}
			} else if err != nil {
				t.Fatal(err)
			}
			if tc.name == "resume" && (result.summary == nil || result.plan.AppDir != s.Plan.AppDir) {
				t.Fatal("authenticated pending plan lost")
			}
		})
	}
}
func TestUpdateCaptionsConfirmationAndSafeResultStates(t *testing.T) {
	s := updateTestSummary()
	for _, lang := range []string{"ar", "en"} {
		text := localizedUpdateConfirmation(lang, s)
		for _, value := range []string{s.Installed.Version, s.Target.Version, s.DataDir, s.BackupArchive} {
			if !strings.Contains(text, value) {
				t.Fatalf("confirmation hides %s", value)
			}
		}
		if localizedUpdateProgress(lang, "تثبيت ملفات الإصدار الجديد") == "" {
			t.Fatal("progress absent")
		}
	}
	for _, tc := range []struct {
		action setup.UpdateAction
		failed bool
		key    string
	}{{setup.UpdateAvailable, false, "updateAction"}, {setup.UpdateResume, false, "updateResumeAction"}, {setup.UpdateOpen, false, "openClinic"}, {setup.UpdateResume, true, "retry"}, {setup.UpdateBlocked, false, "updateBlockedAction"}} {
		s.Action = tc.action
		if key := updatePrimaryKey(s, tc.failed); key != tc.key {
			t.Fatal(key)
		}
	}
	for _, r := range []setup.UpdateResult{{Updated: true, Running: true}, {RolledBack: true, Running: true}, {Updated: true, Running: false}, {Pending: true, Running: true}} {
		r.Origin = "https://PraxisRX:8443"
		want := (r.Updated || r.RolledBack) && r.Running && !r.Pending
		if updateResultCanOpen(r) != want {
			t.Fatal("unsafe open selection")
		}
	}
	s.Action = setup.UpdateAvailable
	s.Target.Version = s.Installed.Version
	if canApplyUpdateSummary(s) {
		t.Fatal("same-version update without a newer build allowed")
	}
	s.Installed.BuiltAt, s.Target.BuiltAt = "2026-11-17T14:39:13Z", "2026-11-21T09:00:00Z"
	if s.Installed.SHA256 == s.Target.SHA256 {
		s.Target.SHA256 = strings.Repeat("e", 64)
	}
	if !canApplyUpdateSummary(s) {
		t.Fatal("newer build of the installed version could not be applied")
	}
	s.Installed.BuiltAt, s.Target.BuiltAt = s.Target.BuiltAt, s.Installed.BuiltAt
	if canApplyUpdateSummary(s) {
		t.Fatal("older build of the installed version allowed")
	}
}

type updateFlowFake struct {
	summary         setup.UpdateSummary
	applied, closed bool
	result          setup.UpdateResult
}

func (p *updateFlowFake) Summary() setup.UpdateSummary { return p.summary }
func (p *updateFlowFake) Apply(context.Context) (setup.UpdateResult, error) {
	p.applied = true
	return p.result, nil
}
func (p *updateFlowFake) Close() { p.closed = true }
func TestUpdateFlowOnlyExplicitNewerConfirmationApplies(t *testing.T) {
	for _, tc := range []struct {
		name                                      string
		action                                    setup.UpdateAction
		accepted, sameVersion, wantApply, wantErr bool
	}{{"update", setup.UpdateAvailable, true, false, true, false}, {"resume", setup.UpdateResume, true, false, true, false}, {"cancel", setup.UpdateAvailable, false, false, false, false}, {"open", setup.UpdateOpen, true, false, false, true}, {"blocked", setup.UpdateBlocked, true, false, false, true}, {"same version bytes differ", setup.UpdateAvailable, true, true, false, true}} {
		t.Run(tc.name, func(t *testing.T) {
			p := &updateFlowFake{summary: updateTestSummary(), result: setup.UpdateResult{Updated: true, Running: true, Origin: "https://PraxisRX:8443"}}
			p.summary.Action = tc.action
			if tc.sameVersion {
				p.summary.Target.Version = p.summary.Installed.Version
			}
			confirmed := false
			outcome, err := resolveUpdate(context.Background(), setup.Locations{}, nil, uninstallPresentation{}, updateFlowOperations{inspect: func(context.Context, setup.Locations, []byte) (updateUIProposal, error) { return p, nil }, confirm: func(s setup.UpdateSummary, _ uninstallPresentation) (bool, error) {
				confirmed = true
				s.Plan.Network.DNS[0] = "changed UI copy"
				return tc.accepted, nil
			}})
			if p.applied != tc.wantApply || outcome.applied != tc.wantApply || (err != nil) != tc.wantErr || !p.closed {
				t.Fatalf("apply %v err %v closed %v", p.applied, err, p.closed)
			}
			if (tc.action == setup.UpdateOpen || tc.action == setup.UpdateBlocked || tc.sameVersion) && confirmed {
				t.Fatal("refused proposal reached confirmation")
			}
			if p.summary.Plan.Network.DNS[0] != "192.168.1.1" {
				t.Fatal("confirmation aliased custody")
			}
		})
	}
}
func TestUpdateNativeConfirmationDisplaysActualScopeAndDefaultsToCancel(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, lang := range []string{"ar", "en"} {
		for _, action := range []setup.UpdateAction{setup.UpdateAvailable, setup.UpdateResume} {
			s := updateTestSummary()
			s.Action = action
			d, err := newUpdateConfirmationDialog(s, uninstallPresentation{language: lang}, true, 360)
			if err != nil {
				t.Fatal(err)
			}
			placeUninstallTestDialog(t, d)
			text := windowText(d.detail)
			for _, value := range []string{s.Installed.Version, s.Target.Version, s.BackupArchive} {
				if !strings.Contains(text, value) {
					t.Fatalf("dialog hides actual scope %s", value)
				}
			}
			if windowText(d.actionButton) != uiText(lang, updatePrimaryKey(s, false)) {
				t.Fatal("wrong primary caption")
			}
			d.handleInput(&message{Window: d.dismiss, Message: 0x0100, WParam: 13})
			if d.choice != setupDialogCancel {
				t.Fatal("default Enter started update")
			}
		}
	}
}

func TestUpdateBlockedEligibilityRetainsVerifiedClinicOpenOnly(t *testing.T) {
	s := updateTestSummary()
	s.Action = setup.UpdateBlocked
	s.Target.Version = s.Installed.Version
	s.Reason = "same clinic release version has different executable bytes"
	if !updateSummaryCanOpen(s) {
		t.Fatal("verified running clinic access hidden by ineligible target")
	}
	if canApplyUpdateSummary(s) || updatePrimaryKey(s, false) != "updateBlockedAction" {
		t.Fatal("blocked target silently became install/update")
	}
	s.Plan = setup.Plan{}
	if updateSummaryCanOpen(s) {
		t.Fatal("unverified blocked state opened clinic")
	}
	s = updateTestSummary()
	s.Action = setup.UpdateResume
	if updateSummaryCanOpen(s) {
		t.Fatal("pending transaction opened clinic")
	}
	s.Action = setup.UpdateBlocked
	w := &wizard{updateSummary: &s, controls: map[int]uintptr{}}
	w.startWithNetworkSelection(func(*wizard, *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		t.Fatal("pending routed ordinary network/install")
		return nil, false, nil
	}, func(uintptr, string) { t.Fatal("blocked update routed ordinary install") })
}

func TestUpdatePendingResultExplainsCauseWithoutCredentialEcho(t *testing.T) {
	r := setup.UpdateResult{Pending: true, BackupArchive: `E:\Backups\updates\id\pre-update.zip`, Remaining: []string{"start-verify", "finish"}}
	for _, tc := range []struct{ message, key string }{{"insufficient free space for protected checkpoint", "updateReasonSpace"}, {"clinic service registration changed", "updateReasonService"}, {"target HTTPS readiness failed", "updateReasonReadiness"}, {"owned object identity changed", "updateReasonAuthority"}, {"checkpoint archive verification failed", "updateReasonCheckpoint"}} {
		for _, lang := range []string{"ar", "en"} {
			_, text := localizedUpdateResult(lang, r, errors.New(tc.message+"; passphrase=fixture-secret-phrase token=fixture-secret-token"))
			if !strings.Contains(text, uiText(lang, tc.key)) || !strings.Contains(text, r.BackupArchive) || !strings.Contains(text, uiText(lang, "updateVerify")) {
				t.Fatal("pending result omitted actionable cause/scope")
			}
			if strings.Contains(text, "fixture-secret") {
				t.Fatal("result echoed credentials")
			}
		}
	}
}

func TestUpdateArabicPathsPreserveLTRFilesystemSyntax(t *testing.T) {
	s := updateTestSummary()
	text := localizedUpdateConfirmation("ar", s)
	for _, path := range []string{s.DataDir, s.BackupArchive} {
		if !strings.Contains(text, "\u202a"+path+"\u202c") {
			t.Fatal("filesystem path inherits Arabic paragraph direction")
		}
	}
	_, text = localizedUpdateResult("ar", setup.UpdateResult{BackupArchive: s.BackupArchive}, nil)
	if !strings.Contains(text, "\u202a"+s.BackupArchive+"\u202c") {
		t.Fatal("result path inherits Arabic paragraph direction")
	}
}
func TestUpdateNativeProgressAdapterPreservesOutcomeAndWorkerError(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, destroy := range []bool{false, true} {
		d, err := newUpdateProgressDialog(uninstallPresentation{language: "en"}, true)
		if err != nil {
			t.Fatal(err)
		}
		placeUninstallTestDialog(t, d)
		failure := errors.New("synthetic checkpoint failure")
		want := setup.UpdateResult{Pending: true, Running: false, Version: "PraxisRX 1.0.0", BackupArchive: `E:\checkpoint.zip`, Completed: []string{"stage"}, Remaining: []string{"finish"}}
		r, e := runUpdateProgress(d, func() updateExecution {
			if destroy {
				procDestroyWindow.Call(d.window)
			}
			progress := make(chan string, 1)
			progress <- "إنشاء نسخة احتياطية مشفرة والتحقق منها"
			close(progress)
			result := make(chan updateApplyResult, 1)
			result <- updateApplyResult{result: want, err: failure}
			return updateExecution{result: result, progress: progress}
		})
		if !errors.Is(e, failure) || !r.Pending || r.Updated || r.Running || r.BackupArchive != want.BackupArchive || len(r.Remaining) != 1 || !d.closed {
			t.Fatalf("adapter lost outcome %+v %v", r, e)
		}
	}
}
func TestUpdateStartupFreshUnavailablePreservesInstall(t *testing.T) {
	s, err := readUpdateStartup(context.Background(), setup.Locations{}, nil, updateStartupOperations{inspect: func(context.Context, setup.Locations, []byte) (setup.UpdateSummary, error) {
		return setup.UpdateSummary{}, setup.ErrUpdateUnavailable
	}, read: func(setup.Locations) (setup.Plan, bool, error) { return setup.Plan{}, false, nil }, check: func(context.Context, setup.Plan) error { t.Fatal("fresh host entered pending guard"); return nil }, verify: func(setup.Plan) error { t.Fatal("fresh host entered repair"); return nil }})
	if err != nil || s.existing || s.summary != nil {
		t.Fatal("fresh installation was blocked")
	}
}

func TestUpdateOutcomeDiscardsStaleOpenEvidence(t *testing.T) {
	s := updateTestSummary()
	w := &wizard{updateSummary: &s, updateCanOpen: true, hostCompleted: true}
	w.acceptUpdateOutcome(updateOutcome{}, errors.New("owned object identity changed"))
	if w.canOpenClinic() || w.hostCompleted || !w.failed {
		t.Fatal("failed reinspection retained stale opening authority")
	}
	s.Running = false
	w.acceptUpdateOutcome(updateOutcome{summary: s}, nil)
	if w.canOpenClinic() {
		t.Fatal("canceled confirmation retained old running state")
	}
	for _, r := range []setup.UpdateResult{{Pending: true, Running: true, Origin: "https://PraxisRX:8443"}, {RolledBack: true, Running: false, Origin: "https://PraxisRX:8443"}, {RolledBack: true, Running: true, Origin: "https://PraxisRX:8443"}} {
		w.acceptUpdateOutcome(updateOutcome{applied: true, summary: s, result: r}, errors.New("synthetic update failure"))
		if w.canOpenClinic() != updateResultCanOpen(r) || w.complete {
			t.Fatal("result state opened an unusable clinic or claimed update success")
		}
	}
}
