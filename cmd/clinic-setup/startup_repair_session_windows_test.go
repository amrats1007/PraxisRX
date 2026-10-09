//go:build windows

package main

import (
	"context"
	"errors"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/setup"
)

type startupRepairThreadProposal struct {
	startupRepairTestProposal
	mu                          sync.Mutex
	threads, reads              []uintptr
	applying, closedDuringApply bool
	started, release            chan struct{}
}

func startupRepairCurrentThread() uintptr {
	thread, _, _ := kernel32.NewProc("GetCurrentThreadId").Call()
	return thread
}

func (p *startupRepairThreadProposal) read() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.reads = append(p.reads, startupRepairCurrentThread())
}
func (p *startupRepairThreadProposal) AffectedPaths() []string {
	p.read()
	return p.startupRepairTestProposal.AffectedPaths()
}
func (p *startupRepairThreadProposal) DataFolder() string {
	p.read()
	return p.startupRepairTestProposal.DataFolder()
}
func (p *startupRepairThreadProposal) BackupFolder() string {
	p.read()
	return p.startupRepairTestProposal.BackupFolder()
}
func (p *startupRepairThreadProposal) LANMode() bool {
	p.read()
	return p.startupRepairTestProposal.LANMode()
}

func (p *startupRepairThreadProposal) AccountName() string {
	p.read()
	return `FIXTURE\Windows user B (S-1-5-21-100-200-300-1001)`
}
func (p *startupRepairThreadProposal) record() {
	p.threads = append(p.threads, startupRepairCurrentThread())
}
func (p *startupRepairThreadProposal) Apply(context.Context) error {
	p.mu.Lock()
	p.record()
	p.applying = true
	p.mu.Unlock()
	if p.started != nil {
		close(p.started)
		<-p.release
	}
	p.mu.Lock()
	p.applying = false
	p.applied = true
	p.mu.Unlock()
	return nil
}
func (p *startupRepairThreadProposal) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.record()
	p.closedDuringApply = p.applying
	p.closed = true
}

func TestStartupRepairWorkerOwnsInspectApplyCloseOnOneThread(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	uiThread := startupRepairCurrentThread()
	proposal := &startupRepairThreadProposal{started: make(chan struct{}), release: make(chan struct{})}
	inspections := 0
	session, err := newStartupRepairSession(context.Background(), setup.Locations{}, func(context.Context, setup.Locations) (startupPermissionRepair, error) {
		inspections++
		proposal.mu.Lock()
		proposal.record()
		proposal.mu.Unlock()
		return proposal, nil
	}, func(p startupRepairPresentation, start func() <-chan error) error {
		if p.language != "en" || !p.dark {
			t.Error("progress lost selected language/theme")
		}
		return <-start()
	}, func() startupRepairPresentation { return startupRepairPresentation{language: "en", dark: true} })
	if err != nil || session == nil {
		t.Fatalf("worker session not available: %v", err)
	}
	if session.DataFolder() != proposal.startupRepairTestProposal.DataFolder() || session.BackupFolder() != proposal.startupRepairTestProposal.BackupFolder() || !session.LANMode() || len(session.AffectedPaths()) != 2 {
		t.Fatal("worker lost cached retained settings")
	}
	account, ok := session.(interface{ AccountName() string })
	if !ok || account.AccountName() != `FIXTURE\Windows user B (S-1-5-21-100-200-300-1001)` {
		t.Fatal("worker lost optional affected Windows account metadata")
	}
	applied := make(chan error, 1)
	go func() { applied <- session.Apply(context.Background()) }()
	select {
	case <-proposal.started:
	case <-time.After(2 * time.Second):
		t.Fatal("worker did not receive Apply")
	}
	closed := make(chan struct{})
	go func() { session.Close(); close(closed) }()
	close(proposal.release)
	select {
	case err := <-applied:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Apply did not finish")
	}
	select {
	case <-closed:
	case <-time.After(2 * time.Second):
		t.Fatal("Close did not acknowledge cleanup")
	}
	proposal.mu.Lock()
	defer proposal.mu.Unlock()
	if inspections != 1 || !proposal.applied || !proposal.closed || proposal.closedDuringApply || len(proposal.threads) != 3 || proposal.threads[0] == uiThread || proposal.threads[0] != proposal.threads[1] || proposal.threads[0] != proposal.threads[2] {
		t.Fatalf("native operations lost worker/thread/serial ownership: %+v", proposal.threads)
	}
	if len(proposal.reads) != 5 {
		t.Fatal("UI repeated native proposal getters")
	}
	for _, thread := range proposal.reads {
		if thread != proposal.threads[0] {
			t.Fatal("native summary getter left worker thread")
		}
	}
}

func TestStartupRepairWorkerCancelClosesWithoutApply(t *testing.T) {
	proposal := &startupRepairThreadProposal{}
	session, err := newStartupRepairSession(context.Background(), setup.Locations{}, func(context.Context, setup.Locations) (startupPermissionRepair, error) {
		proposal.mu.Lock()
		proposal.record()
		proposal.mu.Unlock()
		return proposal, nil
	}, func(_ startupRepairPresentation, start func() <-chan error) error { return <-start() }, func() startupRepairPresentation { return startupRepairPresentation{language: "ar"} })
	if err != nil {
		t.Fatal(err)
	}
	session.Close()
	proposal.mu.Lock()
	defer proposal.mu.Unlock()
	if proposal.applied || !proposal.closed || len(proposal.threads) != 2 || proposal.threads[0] != proposal.threads[1] {
		t.Fatal("cancel applied permissions or failed same-thread cleanup")
	}
}

func TestStartupRepairWorkerCleansInspectionOrProgressFailureWithoutApply(t *testing.T) {
	for _, stage := range []string{"inspection", "progress"} {
		proposal := &startupRepairThreadProposal{}
		failure := errors.New("synthetic unavailable dialog/inspection")
		session, err := newStartupRepairSession(context.Background(), setup.Locations{}, func(context.Context, setup.Locations) (startupPermissionRepair, error) {
			proposal.mu.Lock()
			proposal.record()
			proposal.mu.Unlock()
			if stage == "inspection" {
				return proposal, failure
			}
			return proposal, nil
		}, func(startupRepairPresentation, func() <-chan error) error { return failure }, func() startupRepairPresentation { return startupRepairPresentation{language: "ar"} })
		if stage == "inspection" {
			if !errors.Is(err, failure) || session != nil {
				t.Fatal("inspection failure returned a usable proposal")
			}
		} else {
			if err != nil {
				t.Fatal(err)
			}
			if !errors.Is(session.Apply(context.Background()), failure) {
				t.Fatal("progress failure was omitted")
			}
			session.Close()
			session.Close()
			if session.Apply(context.Background()) == nil {
				t.Fatal("closed proposal allowed another Apply")
			}
		}
		proposal.mu.Lock()
		if !proposal.closed || proposal.applied || len(proposal.threads) != 2 || proposal.threads[0] != proposal.threads[1] {
			t.Fatal("failed inspection/progress leaked native handles or performed repair")
		}
		proposal.mu.Unlock()
	}
}
