//go:build windows

package main

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
	"runtime"
	"sync"
)

type updateNativeProposal interface {
	Summary() setup.UpdateSummary
	Apply(context.Context, func(string)) (setup.UpdateResult, error)
	Close()
}
type updateApplyResult struct {
	result setup.UpdateResult
	err    error
}
type updateExecution struct {
	result   <-chan updateApplyResult
	progress <-chan string
}
type updateProgressRunner func(uninstallPresentation, func() updateExecution) (setup.UpdateResult, error)
type updateWorkerRequest struct {
	ctx      context.Context
	result   chan updateApplyResult
	progress chan string
	close    bool
}
type updateSession struct {
	summary       setup.UpdateSummary
	requests      chan updateWorkerRequest
	done          chan struct{}
	runner        updateProgressRunner
	presentation  uninstallPresentation
	mu            sync.Mutex
	used, closing bool
	closeOnce     sync.Once
}

func copyUpdateSummary(s setup.UpdateSummary) setup.UpdateSummary {
	raw, _ := json.Marshal(s.Plan)

	// Decode into a fresh plan: unmarshaling into existing slices may reuse memory.
	var plan setup.Plan
	_ = json.Unmarshal(raw, &plan)
	s.Plan = plan
	return s
}
func newUpdateSession(ctx context.Context, loc setup.Locations, payload []byte, inspect func(context.Context, setup.Locations, []byte) (updateNativeProposal, error), runner updateProgressRunner, presentation uninstallPresentation) (updateUIProposal, error) {
	s := &updateSession{requests: make(chan updateWorkerRequest, 1), done: make(chan struct{}), runner: runner, presentation: presentation}
	ready := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer close(s.done)
		proposal, err := inspect(ctx, loc, append([]byte(nil), payload...))
		if proposal != nil {
			defer proposal.Close()
		}
		if err != nil || proposal == nil {
			if err == nil {
				err = errors.New("update proposal unavailable")
			}
			ready <- err
			return
		}
		s.summary = copyUpdateSummary(proposal.Summary())
		ready <- nil
		for request := range s.requests {
			if request.close {
				return
			}
			if err := request.ctx.Err(); err != nil {
				close(request.progress)
				request.result <- updateApplyResult{err: err}
				continue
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

			request.result <- updateApplyResult{r, e}
		}
	}()
	if err := <-ready; err != nil {
		<-s.done
		return nil, err
	}
	return s, nil
}
func (s *updateSession) Summary() setup.UpdateSummary { return copyUpdateSummary(s.summary) }
func (s *updateSession) Apply(ctx context.Context) (setup.UpdateResult, error) {
	s.mu.Lock()
	if s.used || s.closing {
		s.mu.Unlock()
		return setup.UpdateResult{}, errors.New("update proposal unavailable")
	}
	s.used = true
	s.mu.Unlock()
	result := make(chan updateApplyResult, 1)
	progress := make(chan string, 64)
	var once sync.Once
	start := func() updateExecution {
		once.Do(func() {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.closing || ctx.Err() != nil {
				err := ctx.Err()
				if err == nil {
					err = errors.New("update proposal unavailable")
				}
				result <- updateApplyResult{err: err}
				close(progress)
				return
			}
			select {
			case <-s.done:
				result <- updateApplyResult{err: errors.New("update proposal unavailable")}
				close(progress)
			case s.requests <- updateWorkerRequest{ctx: ctx, result: result, progress: progress}:
			}
		})
		return updateExecution{result, progress}
	}
	return s.runner(s.presentation, start)
}
func (s *updateSession) Close() {
	s.closeOnce.Do(func() {
		s.mu.Lock()
		s.closing = true
		select {
		case <-s.done:
		case s.requests <- updateWorkerRequest{close: true}:
		}
		s.mu.Unlock()
		<-s.done
	})
}
