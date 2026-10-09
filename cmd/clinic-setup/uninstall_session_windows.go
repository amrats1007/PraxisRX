//go:build windows

package main

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
	"runtime"
	"sync"
)

type uninstallNativeProposal interface {
	Summary() setup.UninstallSummary
	Apply(context.Context, func(string)) (setup.UninstallResult, error)
	Close()
}
type uninstallApplyResult struct {
	result setup.UninstallResult
	err    error
}
type uninstallExecution struct {
	result   <-chan uninstallApplyResult
	progress <-chan string
}
type uninstallProgressRunner func(uninstallPresentation, func() uninstallExecution) (setup.UninstallResult, error)
type uninstallWorkerRequest struct {
	ctx      context.Context
	result   chan uninstallApplyResult
	progress chan string
	close    bool
}
type uninstallSession struct {
	summary       setup.UninstallSummary
	requests      chan uninstallWorkerRequest
	done          chan struct{}
	runner        uninstallProgressRunner
	presentation  uninstallPresentation
	mu            sync.Mutex
	used, closing bool
	closeOnce     sync.Once
}

func copyUninstallSummary(s setup.UninstallSummary) setup.UninstallSummary {
	s.Services = append([]string(nil), s.Services...)
	s.DeletePaths = append([]string(nil), s.DeletePaths...)
	s.RetainedPaths = append([]string(nil), s.RetainedPaths...)
	s.Artifacts = append([]string(nil), s.Artifacts...)
	return s
}
func newUninstallSession(ctx context.Context, loc setup.Locations, options setup.UninstallOptions, inspect func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallNativeProposal, error), runner uninstallProgressRunner, presentation uninstallPresentation) (uninstallUIProposal, error) {
	s := &uninstallSession{requests: make(chan uninstallWorkerRequest, 1), done: make(chan struct{}), runner: runner, presentation: presentation}
	ready := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer close(s.done)
		proposal, err := inspect(ctx, loc, options)
		if proposal != nil {
			defer proposal.Close()
		}
		if err != nil || proposal == nil {
			if err == nil {
				err = errors.New("uninstall proposal unavailable")
			}
			ready <- err
			return
		}
		s.summary = copyUninstallSummary(proposal.Summary())
		ready <- nil
		for request := range s.requests {
			if request.close {
				return
			}
			r, e := proposal.Apply(request.ctx, func(text string) {
				select {
				case request.progress <- text:
				default:
				}
			})
			close(request.progress)
			r.Completed = append([]string(nil), r.Completed...)
			r.Remaining = append([]string(nil), r.Remaining...)
			r.Retained = append([]string(nil), r.Retained...)
			request.result <- uninstallApplyResult{r, e}
		}
	}()
	if err := <-ready; err != nil {
		<-s.done
		return nil, err
	}
	return s, nil
}
func (s *uninstallSession) Summary() setup.UninstallSummary { return copyUninstallSummary(s.summary) }
func (s *uninstallSession) Apply(ctx context.Context) (setup.UninstallResult, error) {
	s.mu.Lock()
	if s.used || s.closing {
		s.mu.Unlock()
		return setup.UninstallResult{}, errors.New("uninstall proposal unavailable")
	}
	s.used = true
	s.mu.Unlock()
	result := make(chan uninstallApplyResult, 1)
	progress := make(chan string, 64)
	var once sync.Once
	start := func() uninstallExecution {
		once.Do(func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.closing || ctx.Err() != nil {
				err := ctx.Err()
				if err == nil {
					err = errors.New("uninstall proposal unavailable")
				}
				result <- uninstallApplyResult{err: err}
				close(progress)
				return
			}
			select {
			case <-s.done:
				result <- uninstallApplyResult{err: errors.New("uninstall proposal unavailable")}
				close(progress)
			case s.requests <- uninstallWorkerRequest{ctx: ctx, result: result, progress: progress}:
			}
		})
		return uninstallExecution{result, progress}
	}
	return s.runner(s.presentation, start)
}
func (s *uninstallSession) Close() {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closing = true
		select {
		case <-s.done:
		case s.requests <- uninstallWorkerRequest{close: true}:
		}
		s.mu.Unlock()
		<-s.done
	})
}
