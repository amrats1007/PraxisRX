//go:build windows

package main

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
	"runtime"
	"sync"
	"testing"
)

type uninstallThreadProposal struct {
	mu              sync.Mutex
	threads         []uintptr
	summary         setup.UninstallSummary
	applied, closed bool
	result          setup.UninstallResult
	discardResult   bool
}

func (p *uninstallThreadProposal) record() {
	p.threads = append(p.threads, startupRepairCurrentThread())
}
func (p *uninstallThreadProposal) Summary() setup.UninstallSummary {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.record()
	return p.summary
}
func (p *uninstallThreadProposal) Apply(_ context.Context, progress func(string)) (setup.UninstallResult, error) {
	p.mu.Lock()
	p.record()
	p.applied = true
	p.mu.Unlock()
	progress("service removed")
	if p.result.Completed != nil {
		return p.result, nil
	}
	return setup.UninstallResult{Completed: []string{"PraxisRX"}}, nil
}
func (p *uninstallThreadProposal) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.record()
	p.closed = true
	if p.discardResult {
		p.result.Completed[0] = "closed native storage"
	}
}

func TestUninstallWorkerResultSurvivesNativeClose(t *testing.T) {
	p := &uninstallThreadProposal{result: setup.UninstallResult{Completed: []string{"PraxisRX"}}, discardResult: true}
	s, e := newUninstallSession(context.Background(), setup.Locations{}, setup.UninstallOptions{}, func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallNativeProposal, error) {
		return p, nil
	}, func(_ uninstallPresentation, start func() uninstallExecution) (setup.UninstallResult, error) {
		x := start()
		r := <-x.result
		return r.result, r.err
	}, uninstallPresentation{})
	if e != nil {
		t.Fatal(e)
	}
	r, e := s.Apply(context.Background())
	s.Close()
	if e != nil || len(r.Completed) != 1 || r.Completed[0] != "PraxisRX" {
		t.Fatal("UI result aliases native proposal storage")
	}
}

// Moving any proposal operation onto the UI thread or returning aliased slices
// would break native mutex custody or allow the confirmation to change scope.
func TestUninstallWorkerOwnsProposalAndCopiesSummary(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ui := startupRepairCurrentThread()
	p := &uninstallThreadProposal{summary: setup.UninstallSummary{Role: "host", Mode: setup.UninstallServices, Services: []string{"PraxisRX"}}}
	s, e := newUninstallSession(context.Background(), setup.Locations{}, setup.UninstallOptions{}, func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallNativeProposal, error) {
		p.mu.Lock()
		p.record()
		p.mu.Unlock()
		return p, nil
	}, func(_ uninstallPresentation, start func() uninstallExecution) (setup.UninstallResult, error) {
		x := start()
		r := <-x.result
		return r.result, r.err
	}, uninstallPresentation{})
	if e != nil {
		t.Fatal(e)
	}
	copy := s.Summary()
	copy.Services[0] = "unrelated"
	if s.Summary().Services[0] != "PraxisRX" {
		t.Fatal("summary is aliased")
	}
	r, e := s.Apply(context.Background())
	s.Close()
	if e != nil || len(r.Completed) != 1 {
		t.Fatalf("result lost: %+v %v", r, e)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.threads) != 4 || p.threads[0] == ui || !p.applied || !p.closed {
		t.Fatalf("native custody lost: %v", p.threads)
	}
	for _, thread := range p.threads {
		if thread != p.threads[0] {
			t.Fatalf("native thread changed: %v", p.threads)
		}
	}
}

func TestUninstallWorkerUIFailureOrCanceledContextNeverApplies(t *testing.T) {
	for _, cancel := range []bool{false, true} {
		p := &uninstallThreadProposal{}
		failure := errors.New("synthetic progress UI failure")
		ctx, cancelFn := context.WithCancel(context.Background())
		s, e := newUninstallSession(context.Background(), setup.Locations{}, setup.UninstallOptions{}, func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallNativeProposal, error) {
			return p, nil
		}, func(_ uninstallPresentation, start func() uninstallExecution) (setup.UninstallResult, error) {
			if !cancel {
				return setup.UninstallResult{}, failure
			}
			x := start()
			r := <-x.result
			return r.result, r.err
		}, uninstallPresentation{})
		if e != nil {
			t.Fatal(e)
		}
		if cancel {
			cancelFn()
		}
		_, e = s.Apply(ctx)
		s.Close()
		cancelFn()
		if e == nil {
			t.Fatal("failure ignored")
		}
		p.mu.Lock()
		if p.applied || !p.closed {
			t.Fatal("UI/context cancellation applied or leaked")
		}
		p.mu.Unlock()
	}
}
