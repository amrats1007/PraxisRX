//go:build windows

package main

import (
	"context"
	"errors"
	"runtime"
	"sync"

	"github.com/misktech/praxisrx/internal/setup"
)

type startupRepairProgressRunner func(startupRepairPresentation, func() <-chan error) error

type startupRepairRequest struct {
	context context.Context
	result  chan error
	close   bool
}

// Native proposal handles and the named setup mutex belong to one OS thread.
// The UI reads only this copied summary and exchanges requests with its owner.
type startupRepairSession struct {
	summary       startupRepairSummary
	requests      chan startupRepairRequest
	done          chan struct{}
	progress      startupRepairProgressRunner
	presentation  func() startupRepairPresentation
	mu            sync.Mutex
	used, closing bool
	closeOnce     sync.Once
}

func newStartupRepairSession(ctx context.Context, loc setup.Locations, inspect func(context.Context, setup.Locations) (startupPermissionRepair, error), progress startupRepairProgressRunner, presentation func() startupRepairPresentation) (startupPermissionRepair, error) {
	s := &startupRepairSession{requests: make(chan startupRepairRequest, 1), done: make(chan struct{}), progress: progress, presentation: presentation}
	ready := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer close(s.done)
		proposal, err := inspect(ctx, loc)
		if proposal != nil {
			defer proposal.Close()
		}
		if err != nil || proposal == nil {
			if err == nil {
				err = errors.New("permission repair proposal is no longer available")
			}
			ready <- err
			return
		}
		s.summary = startupRepairSummary{paths: append([]string(nil), proposal.AffectedPaths()...), dataFolder: proposal.DataFolder(), backupFolder: proposal.BackupFolder(), lan: proposal.LANMode()}
		if account, ok := proposal.(startupPermissionRepairAccount); ok {
			s.summary.accountName = account.AccountName()
		}
		ready <- nil
		for request := range s.requests {
			if request.close {
				return
			}
			request.result <- proposal.Apply(request.context)
		}
	}()
	if err := <-ready; err != nil {
		<-s.done // Native cleanup must finish before returning an inspection error.
		return nil, err
	}
	return s, nil
}

func (s *startupRepairSession) AffectedPaths() []string {
	return append([]string(nil), s.summary.paths...)
}
func (s *startupRepairSession) DataFolder() string   { return s.summary.dataFolder }
func (s *startupRepairSession) BackupFolder() string { return s.summary.backupFolder }
func (s *startupRepairSession) LANMode() bool        { return s.summary.lan }
func (s *startupRepairSession) AccountName() string  { return s.summary.accountName }

func (s *startupRepairSession) Apply(ctx context.Context) error {
	s.mu.Lock()
	if s.used || s.closing {
		s.mu.Unlock()
		return errors.New("permission repair proposal is no longer available")
	}
	s.used = true
	s.mu.Unlock()
	result := make(chan error, 1)
	var startOnce sync.Once
	start := func() <-chan error {
		startOnce.Do(func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.closing {
				result <- errors.New("permission repair proposal is no longer available")
				return
			}
			if err := ctx.Err(); err != nil {
				result <- err
				return
			}
			select {
			case <-s.done:
				result <- errors.New("permission repair proposal is no longer available")
			case s.requests <- startupRepairRequest{context: ctx, result: result}:
			}
		})
		return result
	}
	return s.progress(s.presentation(), start)
}

func (s *startupRepairSession) Close() {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closing = true
		select {
		case <-s.done:
		case s.requests <- startupRepairRequest{close: true}:
		}
		s.mu.Unlock()
		<-s.done
	})
}
