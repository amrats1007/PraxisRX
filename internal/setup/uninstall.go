package setup

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"io"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

type UninstallMode string

const (
	UninstallServices UninstallMode = "services"
	UninstallFull     UninstallMode = "full"
)

type UninstallOptions struct {
	Mode UninstallMode
}
type UninstallSummary struct {
	Role                                            string
	LAN                                             bool
	Mode                                            UninstallMode
	Services, DeletePaths, RetainedPaths, Artifacts []string
}
type UninstallResult struct{ Completed, Remaining, Retained []string }

type UninstallInventoryReason string

const (
	UninstallInventoryDuplicate    UninstallInventoryReason = "duplicate"
	UninstallInventoryNew          UninstallInventoryReason = "new"
	UninstallInventoryReplaced     UninstallInventoryReason = "replaced"
	UninstallInventoryReintroduced UninstallInventoryReason = "reintroduced"
	UninstallInventoryMissing      UninstallInventoryReason = "missing"
)

// UninstallInventoryError identifies the captured path requiring review without
// disclosing file contents or granting authority to adopt a changed object.
type UninstallInventoryError struct {
	Path   string
	Reason UninstallInventoryReason
}

func (e *UninstallInventoryError) Error() string {
	message := "uninstall retry found a replaced or new object"
	switch e.Reason {
	case UninstallInventoryDuplicate:
		message = "uninstall receipt has duplicate objects"
	case UninstallInventoryMissing:
		message = "uninstall retry found an unaccounted missing object"
	}
	return fmt.Sprintf("%s (%s): %s", message, e.Reason, e.Path)
}

var ErrUninstallUnavailable = errors.New("no authenticated local installation is available")
var ErrUninstallFullRetry = errors.New("partial full removal requires authenticated full-removal retry")
var ErrUninstallHostRequired = errors.New("local uninstall is available only on the clinic host with an authenticated installation; client and browser computers are outside this action")

func requireUninstallHostPresence(ctx context.Context, discover func(context.Context) (bool, bool, error)) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if discover == nil {
		return ErrUninstallHostRequired
	}
	journalPresent, receiptPresent, err := discover(ctx)
	if err != nil {
		return err
	}
	if !journalPresent && !receiptPresent {
		return ErrUninstallHostRequired
	}
	return nil
}

type uninstallFiles interface {
	Entries() []platform.UninstallEntry
	ReadFile(context.Context, string, int64) ([]byte, error)
	Verify(context.Context) error
	Delete(context.Context, string) error
	Close()
}
type uninstallEffect struct {
	Name  string
	Apply func(context.Context) error
}
type uninstallManifest struct {
	Version       int                                 `json:"version"`
	Mode          UninstallMode                       `json:"mode"`
	Plan          Plan                                `json:"plan"`
	ReleaseSHA256 string                              `json:"releaseSHA256"`
	ControlHashes map[string]string                   `json:"controlHashes"`
	RootEntries   []platform.UninstallEntry           `json:"rootEntries"`
	Services      map[string]uninstallServiceEvidence `json:"services"`
	Artifacts     []uninstallArtifactEvidence         `json:"artifacts"`
	Entries       []platform.UninstallEntry           `json:"entries"`
	Intent        map[string]bool                     `json:"intent"`
	Done          map[string]bool                     `json:"done"`
	// Captured before deletion; retry authority survives removal of history.
	UpdateHistory []updateManifest `json:"updateHistory,omitempty"`
}
type uninstallServiceEvidence struct {
	Executable, Config, Account, Authority string
	ServiceType, SIDType, StartType        uint32
	Configuration, DisabledConfiguration   [32]byte
	Running                                bool
}
type uninstallArtifactEvidence struct{ Name, Kind, Path, Origin, Evidence string }
type uninstallDependencies struct {
	verify        func(context.Context) error
	freeze        func(context.Context, string) (func(context.Context) error, error)
	stop          func(context.Context, string) error
	removeService func(context.Context, string) error
	lock          func(context.Context) (io.Closer, error)
	inventory     func(context.Context) (uninstallFiles, error)
	save          func(context.Context, *uninstallManifest) error
	finalize      func(context.Context) error
	close         func()
}
type UninstallProposal struct {
	mu             sync.Mutex
	summary        UninstallSummary
	manifest       uninstallManifest
	deps           uninstallDependencies
	effects        []uninstallEffect
	extraRemaining []string
	closed, used   bool
}

func (p *UninstallProposal) Summary() UninstallSummary {
	p.mu.Lock()
	defer p.mu.Unlock()
	s := p.summary
	s.Services = append([]string(nil), s.Services...)
	s.DeletePaths = append([]string(nil), s.DeletePaths...)
	s.RetainedPaths = append([]string(nil), s.RetainedPaths...)
	s.Artifacts = append([]string(nil), s.Artifacts...)
	return s
}

// Apply is the sole mutation boundary. Inspect, Summary and Close perform no
// host changes. Native dependencies are retained objects, never name-based
// commands that might select a replacement service or pathname tree.
func (p *UninstallProposal) Apply(ctx context.Context, progress func(string)) (result UninstallResult, err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	result.Retained = append([]string(nil), p.summary.RetainedPaths...)
	result.Remaining = append([]string(nil), p.extraRemaining...)
	var pending []string
	for _, name := range p.summary.Services {
		pending = append(pending, "service:"+name)
	}
	if p.summary.Mode == UninstallFull {
		for _, effect := range p.effects {
			pending = append(pending, effect.Name)
		}
		if p.summary.Role == "host" {
			for _, path := range p.summary.DeletePaths {
				pending = append(pending, "file:"+path)
			}
		}
	}
	defer func() {
		seen := map[string]bool{}
		for _, name := range result.Remaining {
			seen[name] = true
		}
		for _, name := range pending {
			if !p.manifest.Done[name] && !seen[name] {
				result.Remaining = append(result.Remaining, name)
				seen[name] = true
			}
		}
	}()
	if p.closed || p.used {
		return result, errors.New("uninstall proposal is no longer available")
	}
	if err = ctx.Err(); err != nil {
		return result, err
	}
	if p.deps.verify == nil {
		return result, ErrUninstallUnavailable
	}
	if err = p.deps.verify(ctx); err != nil {
		return result, err
	}
	p.used = true
	if p.manifest.Intent == nil {
		p.manifest.Intent = map[string]bool{}
	}
	if p.manifest.Done == nil {
		p.manifest.Done = map[string]bool{}
	}
	if p.summary.Mode == UninstallFull {
		if p.deps.save == nil {
			return result, errors.New("private uninstall retry authority is unavailable")
		}
		if err = p.deps.save(ctx, &p.manifest); err != nil {
			return result, err
		}
	}
	var restore []func(context.Context) error
	irreversible := false
	for name := range p.manifest.Intent {
		if strings.HasPrefix(name, "service:") || strings.HasPrefix(name, "file:") || strings.HasPrefix(name, "certificate:") || strings.HasPrefix(name, "shortcut:") || strings.HasPrefix(name, "hosts:") || strings.HasPrefix(name, "firewall:") || strings.HasPrefix(name, "network:") {
			irreversible = true
		}
	}
	defer func() {
		if err == nil || irreversible {
			return
		}
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 90*time.Second)
		defer cancel()
		for i := len(restore) - 1; i >= 0; i-- {
			err = errors.Join(err, restore[i](cleanup))
		}
	}()
	for _, name := range p.summary.Services {
		if p.manifest.Done["service:"+name] {
			continue
		}
		if p.deps.freeze == nil || p.deps.stop == nil || p.deps.removeService == nil {
			return result, errors.New("authenticated service removal is unavailable")
		}
		if p.summary.Mode == UninstallFull {
			p.manifest.Intent["freeze:"+name] = true
			if err = p.deps.save(ctx, &p.manifest); err != nil {
				return result, err
			}
		}
		undo, e := p.deps.freeze(ctx, name)
		if undo != nil {
			restore = append(restore, undo)
		}
		if e != nil {
			return result, e
		}
		if p.summary.Mode == UninstallFull {
			p.manifest.Done["freeze:"+name] = true
			if err = p.deps.save(ctx, &p.manifest); err != nil {
				return result, err
			}
		}
	}
	// Never stop a guard before the clinic it protects.
	for _, name := range p.summary.Services {
		if !p.manifest.Done["service:"+name] {
			if err = p.deps.stop(ctx, name); err != nil {
				return result, err
			}
		}
	}
	if err = p.deps.verify(ctx); err != nil {
		return result, err
	}
	var files uninstallFiles
	var lock io.Closer
	if p.summary.Mode == UninstallFull && p.summary.Role == "host" {
		if p.deps.lock == nil || p.deps.inventory == nil {
			return result, errors.New("authenticated storage removal is unavailable")
		}
		lock, err = p.deps.lock(ctx)
		if err != nil {
			return result, err
		}
		defer lock.Close()
		previousEntryCount := len(p.manifest.Entries)
		files, err = p.deps.inventory(ctx)
		if err != nil {
			return result, err
		}
		defer files.Close()
		entries := files.Entries()
		if len(p.manifest.Entries) == 0 {
			p.manifest.Entries = entries
			if err = p.deps.save(ctx, &p.manifest); err != nil {
				return result, err
			}
		} else if err = verifyUninstallRetryEntries(p.manifest, entries); err != nil {
			return result, err
		}
		for _, entry := range p.manifest.Entries {
			pending = append(pending, "file:"+entry.Path)
		}
		if err = files.Verify(ctx); err != nil {
			return result, err
		}
		// Native retry reconciliation may add freshly pinned SQLite sidecars.
		// Publish their exact identities before recording any removal effect.
		if previousEntryCount > 0 && len(p.manifest.Entries) > previousEntryCount {
			if err = p.deps.save(ctx, &p.manifest); err != nil {
				return result, err
			}
		}
	}
	run := func(name string, action func(context.Context) error) error {
		if p.manifest.Done[name] {
			result.Completed = append(result.Completed, name)
			return nil
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if p.summary.Mode == UninstallFull {
			p.manifest.Intent[name] = true
			if err := p.deps.save(ctx, &p.manifest); err != nil {
				return err
			}
		}
		irreversible = true
		if progress != nil {
			progress(name)
		}
		if err := action(ctx); err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		p.manifest.Done[name] = true
		result.Completed = append(result.Completed, name)
		if p.summary.Mode == UninstallFull {
			return p.deps.save(ctx, &p.manifest)
		}
		return nil
	}
	for _, name := range p.summary.Services {
		n := name
		if err = run("service:"+n, func(ctx context.Context) error { return p.deps.removeService(ctx, n) }); err != nil {
			return result, err
		}
	}
	if p.summary.Mode == UninstallServices {
		return result, nil
	}
	for _, effect := range p.effects {
		if err = run(effect.Name, effect.Apply); err != nil {
			return result, err
		}
	}
	if p.summary.Role == "host" {
		if err = p.deps.verify(ctx); err != nil {
			return result, err
		}
	}
	if files != nil {
		entries := append([]platform.UninstallEntry(nil), p.manifest.Entries...)
		sort.SliceStable(entries, func(i, j int) bool { return len(entries[i].Path) > len(entries[j].Path) })
		lockPath := filepath.Join(p.manifest.Plan.Runtime.DataDir, ".instance.lock")
		for i, entry := range entries {
			if entry.Path == lockPath {
				entries = append(entries[:i], entries[i+1:]...)
				for j, parent := range entries {
					if parent.Path == p.manifest.Plan.Runtime.DataDir {
						entries = append(entries, platform.UninstallEntry{})
						copy(entries[j+1:], entries[j:])
						entries[j] = entry
						break
					}
				}
				break
			}
		}
		present := map[string]bool{}
		for _, entry := range files.Entries() {
			present[strings.ToLower(entry.Path)] = true
		}
		for _, entry := range entries {
			e := entry
			if lock != nil && e.Path == lockPath {
				if err = lock.Close(); err != nil {
					return result, err
				}
			}
			if err = run("file:"+e.Path, func(ctx context.Context) error {
				if !present[strings.ToLower(e.Path)] && p.manifest.Intent["file:"+e.Path] {
					return nil
				}
				return files.Delete(ctx, e.Path)
			}); err != nil {
				return result, err
			}
		}
	}
	if p.summary.Role == "host" {
		if err = p.deps.verify(ctx); err != nil {
			return result, err
		}
	}
	if p.deps.finalize != nil {
		if err = p.deps.finalize(ctx); err != nil {
			result.Remaining = append(result.Remaining, "private uninstall retry receipt")
			return result, err
		}
	}
	return result, nil
}

func verifyUninstallRetryEntries(m uninstallManifest, current []platform.UninstallEntry) error {
	expected := map[string]platform.UninstallEntry{}
	for _, entry := range m.Entries {
		key := strings.ToLower(entry.Path)
		if _, ok := expected[key]; ok {
			return &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryDuplicate}
		}
		expected[key] = entry
	}
	for _, entry := range current {
		key := strings.ToLower(entry.Path)
		old, ok := expected[key]
		if !ok {
			return &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryNew}
		}
		if old != entry {
			return &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryReplaced}
		}
		if m.Done["file:"+old.Path] {
			return &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryReintroduced}
		}
		delete(expected, key)
	}
	for _, entry := range expected {
		if !m.Intent["file:"+entry.Path] {
			return &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryMissing}
		}
	}
	return nil
}

func (p *UninstallProposal) Close() {
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.closed = true
	if p.deps.close != nil {
		p.deps.close()
	}
}
