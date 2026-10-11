//go:build windows

package setup

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
)

func uninstallNetworkPinFixture(t *testing.T) (string, string) {
	t.Helper()
	base, err := filepath.Abs(filepath.Join("..", "..", ".local", "uninstall-network-pin-fixtures"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(base, 0700); err != nil {
		t.Fatal(err)
	}
	root, err := os.MkdirTemp(base, "config-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if !strings.HasPrefix(root, base+string(os.PathSeparator)) {
			t.Fatal("network pin fixture escaped its owned parent")
		}
		if err := os.RemoveAll(root); err != nil {
			t.Error(err)
		}
	})
	journal := filepath.Join(root, "setup-state.json")
	if err = os.WriteFile(journal, []byte("synthetic journal bytes"), 0600); err != nil {
		t.Fatal(err)
	}
	return root, journal
}

// Private authority changes ACL validation, but not the handle sharing under
// test. Ordinary disposable roots let this lifetime regression run unelevated.
func TestUninstallNetworkJournalPinBlocksOwnedDirectoryUntilReleased(t *testing.T) {
	ctx := context.Background()
	root, journal := uninstallNetworkPinFixture(t)
	journalPin, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: journal}})
	if err != nil {
		t.Fatal(err)
	}
	artifacts := &nativeUninstallArtifacts{closers: []func(){journalPin.Close}}
	defer artifacts.Close()
	files, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer files.Close()
	if err = files.Delete(ctx, journal); err != nil {
		t.Fatal(err)
	}
	if err = files.Delete(ctx, root); err == nil {
		t.Fatal("retained network journal pin did not block owned config removal")
	}
	t.Logf("retained journal pin blocks directory removal: %v", err)
	if _, err = os.Lstat(root); err != nil {
		t.Fatalf("blocked owned directory disappeared: %v", err)
	}
	artifacts.Close()
	if err = files.Delete(ctx, root); err != nil {
		t.Fatalf("released journal pin still prevents directory removal: %v", err)
	}
	if _, err = os.Lstat(root); !os.IsNotExist(err) {
		t.Fatalf("owned directory remains after pin release: %v", err)
	}
}

func TestUninstallNetworkJournalPinTransfersToDeletionInventory(t *testing.T) {
	ctx := context.Background()
	root, journal := uninstallNetworkPinFixture(t)
	journalPin, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: journal}})
	if err != nil {
		t.Fatal(err)
	}
	artifacts := &nativeUninstallArtifacts{networkJournalPin: journalPin, closers: []func(){journalPin.Close}}
	defer artifacts.Close()
	authority, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: journal}})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { authority.Close() }()
	rootCustody, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer rootCustody.Close()
	expected := append(rootCustody.Entries(), authority.Entries()...)
	p := &UninstallProposal{
		summary:  UninstallSummary{Role: "host", Mode: UninstallFull, DeletePaths: []string{root}},
		manifest: uninstallManifest{Version: 1, Mode: UninstallFull, RootEntries: expected, Intent: map[string]bool{}, Done: map[string]bool{}},
	}
	p.deps = uninstallDependencies{
		verify: func(ctx context.Context) error {
			if authority != nil {
				if err := authority.Verify(ctx); err != nil {
					return err
				}
				return rootCustody.Verify(ctx)
			}
			return ctx.Err()
		},
		save: func(ctx context.Context, _ *uninstallManifest) error { return ctx.Err() },
		lock: func(context.Context) (io.Closer, error) { return uninstallNoLock{}, nil },
		inventory: func(ctx context.Context) (uninstallFiles, error) {
			authority.Close()
			authority = nil
			rootCustody.Close()
			artifacts.releaseInventoryPins()
			files, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: root}})
			if err != nil {
				return nil, err
			}
			if err = verifyUninstallAuthorityTransfer(expected, files.Entries(), &p.manifest); err != nil {
				files.Close()
				return nil, err
			}
			raw, err := files.ReadFile(ctx, journal, 128)
			if err != nil || string(raw) != "synthetic journal bytes" {
				files.Close()
				return nil, fmt.Errorf("fixture journal changed during custody transfer: %q %v", raw, err)
			}
			return files, nil
		},
	}
	result, err := p.Apply(ctx, nil)
	if err != nil || len(result.Remaining) != 0 {
		t.Fatalf("network journal inspection pin obstructed full fixture removal: %+v %v", result, err)
	}
	for _, path := range []string{journal, root} {
		if _, err = os.Lstat(path); !os.IsNotExist(err) {
			t.Fatalf("owned fixture path remains after inventory handoff: %s: %v", path, err)
		}
	}
	artifacts.releaseInventoryPins()
	artifacts.Close()
}

func TestUninstallInventoryPinReleasePreservesArtifactEffectHandles(t *testing.T) {
	ctx := context.Background()
	root, journal := uninstallNetworkPinFixture(t)
	public := filepath.Join(root, "root-ca.crt")
	if err := os.WriteFile(public, []byte("synthetic public root"), 0600); err != nil {
		t.Fatal(err)
	}
	_, effectPath := uninstallNetworkPinFixture(t)
	var pins []*platform.UninstallFiles
	for _, path := range []string{journal, public, effectPath} {
		pin, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path}})
		if err != nil {
			for _, pin := range pins {
				pin.Close()
			}
			t.Fatal(err)
		}
		pins = append(pins, pin)
	}
	artifacts := &nativeUninstallArtifacts{networkJournalPin: pins[0], publicPin: pins[1], closers: []func(){pins[0].Close, pins[1].Close, pins[2].Close}}
	defer artifacts.Close()
	artifacts.releaseInventoryPins()
	files, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer files.Close()
	for _, entry := range files.Entries() {
		if err = files.Delete(ctx, entry.Path); err != nil {
			t.Fatalf("inspection pin retained after inventory handoff: %v", err)
		}
	}
	if _, err = os.Lstat(root); !os.IsNotExist(err) {
		t.Fatalf("owned fixture root remains: %v", err)
	}
	if raw, err := pins[2].ReadFile(ctx, effectPath, 128); err != nil || string(raw) != "synthetic journal bytes" {
		t.Fatalf("inventory handoff closed artifact effect custody: %q %v", raw, err)
	}
	artifacts.Close()
	artifacts.Close()
	artifacts.releaseInventoryPins()
	if err = pins[2].Verify(ctx); err == nil {
		t.Fatal("proposal cleanup left artifact effect custody open")
	}
}
