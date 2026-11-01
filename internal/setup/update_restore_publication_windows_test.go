//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"os"
	"path/filepath"
	"testing"
)

func TestUpdateNativeRestorePublisherResumesBothPublicationCuts(t *testing.T) {
	for _, cut := range []int{3, 4} {
		t.Run(map[int]string{3: "before-rename", 4: "after-rename-before-completion"}[cut], func(t *testing.T) {
			ctx := context.Background()
			base := t.TempDir()
			allowNativeUpdateFixtureOwnerRestore(t, base)
			data := filepath.Join(base, "live")
			stage := filepath.Join(base, ".praxisrx-update-123456")
			os.Mkdir(data, 0700)
			os.Mkdir(stage, 0700)
			os.Mkdir(filepath.Join(stage, "blobs"), 0700)
			os.WriteFile(filepath.Join(stage, "clinic.db"), []byte("verified archive data"), 0600)
			m := updateManifest{Plan: Plan{Runtime: Runtime{DataDir: data, StateDir: filepath.Join(base, "state")}}, RestoreDir: filepath.Join(base, "live.update-restore-test"), Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
			n := &nativeUpdate{}
			if e := n.capture(ctx, &m, data, true); e != nil {
				t.Fatal(e)
			}
			var durable []byte
			calls := 0
			powerCut := errors.New("simulated power cut")
			n.saveFixture = func(_ context.Context, m *updateManifest) error {
				calls++
				if calls == cut {
					return powerCut
				}
				durable, _ = json.Marshal(m)
				return nil
			}
			if e := n.publishRestoreStage(ctx, &m, stage); !errors.Is(e, powerCut) || calls != cut {
				t.Fatalf("publication did not reach intended cut: calls %d want %d, error: %v", calls, cut, e)
			}
			m = updateManifest{}
			if e := json.Unmarshal(durable, &m); e != nil {
				t.Fatal(e)
			}
			if m.RestoreStage != stage || !m.Intent["data:checkpoint-publish"] {
				t.Fatal("durable callback did not bind exact staging path")
			}
			retry := &nativeUpdate{saveFixture: func(context.Context, *updateManifest) error { return nil }}
			defer retry.Close()
			if e := retry.resumeRestorePublication(ctx, &m); e != nil {
				t.Fatal(e)
			}
			if !m.Done["data:checkpoint-publish"] {
				t.Fatal("restored publication not completed")
			}
			if _, e := os.Stat(stage); !os.IsNotExist(e) {
				t.Fatal("old staging path remains after replay")
			}
			raw, e := os.ReadFile(filepath.Join(m.RestoreDir, "clinic.db"))
			if e != nil || string(raw) != "verified archive data" {
				t.Fatal("verified checkpoint bytes changed", e)
			}
		})
	}
}

func TestUpdateNativeRestorePreparationFailureRetainsDurableStageAuthority(t *testing.T) {
	ctx := context.Background()
	base := t.TempDir()
	allowNativeUpdateFixtureOwnerRestore(t, base)
	data := filepath.Join(base, "live")
	stage := filepath.Join(base, ".praxisrx-update-123456")
	os.Mkdir(data, 0700)
	os.Mkdir(stage, 0700)
	os.WriteFile(filepath.Join(stage, "clinic.db"), []byte("authenticated"), 0600)
	m := updateManifest{Plan: Plan{Runtime: Runtime{DataDir: data}}, RestoreDir: data + ".restore", Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
	var durable []byte
	n := &nativeUpdate{fixture: &updateNativeFixtureEffects{prepare: func(string) error { return errors.New("injected first preparation failure") }}, saveFixture: func(_ context.Context, m *updateManifest) error { durable, _ = json.Marshal(m); return nil }}
	n.capture(ctx, &m, data, true)
	if e := n.publishRestoreStage(ctx, &m, stage); e == nil {
		t.Fatal("preparation failure ignored")
	}
	m = updateManifest{}
	if e := json.Unmarshal(durable, &m); e != nil {
		t.Fatal(e)
	}
	if m.RestoreStage != stage || !m.Intent["data:stage-prepare"] || m.Done["data:stage-prepare"] || m.Objects[stage].Path != stage || m.Hashes[filepath.Join(stage, "clinic.db")] != updateHash([]byte("authenticated")) {
		t.Fatal("early error retained an unowned stage")
	}
	if e := n.resumeRestorePublication(ctx, &m); e == nil {
		t.Fatal("incomplete preparation was published on retry")
	}
	if _, e := os.Stat(m.RestoreDir); !os.IsNotExist(e) {
		t.Fatal("incomplete stage was published")
	}
}

func TestUpdateNativeRestoreRejectsUnexpectedChildDuringPreparation(t *testing.T) {
	ctx := context.Background()
	base := t.TempDir()
	allowNativeUpdateFixtureOwnerRestore(t, base)
	data := filepath.Join(base, "live")
	stage := filepath.Join(base, ".praxisrx-update-123456")
	os.Mkdir(data, 0700)
	os.Mkdir(stage, 0700)
	os.Mkdir(filepath.Join(stage, "blobs"), 0700)
	os.WriteFile(filepath.Join(stage, "clinic.db"), []byte("authenticated"), 0600)
	m := updateManifest{Plan: Plan{Runtime: Runtime{DataDir: data}}, RestoreDir: data + ".restore", Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
	n := &nativeUpdate{fixture: &updateNativeFixtureEffects{prepare: func(stage string) error {
		return os.WriteFile(filepath.Join(stage, "blobs", "foreign.blob"), []byte("not in archive"), 0600)
	}}, saveFixture: func(context.Context, *updateManifest) error { return nil }}
	defer n.Close()
	if e := n.capture(ctx, &m, data, true); e != nil {
		t.Fatal(e)
	}
	if e := n.publishRestoreStage(ctx, &m, stage); e == nil {
		t.Fatal("unauthenticated extra child was published")
	}
	if m.Done["data:stage-prepare"] {
		t.Fatal("unknown child entered durable completed inventory")
	}
	if _, e := os.Stat(m.RestoreDir); !os.IsNotExist(e) {
		t.Fatal("unknown child published")
	}
}

func TestUpdateNativeRestoreRejectsMutationAfterMetadataAssembly(t *testing.T) {
	for _, mutation := range []string{"extra-child", "replace-authenticated-file"} {
		t.Run(mutation, func(t *testing.T) {
			ctx := context.Background()
			base := t.TempDir()
			allowNativeUpdateFixtureOwnerRestore(t, base)
			data := filepath.Join(base, "live")
			stage := filepath.Join(base, ".praxisrx-update-123456")
			os.Mkdir(data, 0700)
			os.Mkdir(stage, 0700)
			os.Mkdir(filepath.Join(stage, "blobs"), 0700)
			os.WriteFile(filepath.Join(stage, "clinic.db"), []byte("authenticated"), 0600)
			m := updateManifest{Plan: Plan{Runtime: Runtime{DataDir: data}}, RestoreDir: data + ".restore", Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
			var durable []byte
			n := &nativeUpdate{fixture: &updateNativeFixtureEffects{prepared: func(stage string) error {
				if mutation == "extra-child" {
					return os.WriteFile(filepath.Join(stage, "blobs", "foreign.blob"), []byte("foreign"), 0600)
				}
				path := filepath.Join(stage, "clinic.db")
				if e := os.Rename(path, filepath.Join(base, "retained-original")); e != nil {
					return e
				}
				return os.WriteFile(path, []byte("authenticated"), 0600)
			}}, saveFixture: func(_ context.Context, m *updateManifest) error { durable, _ = json.Marshal(m); return nil }}
			defer n.Close()
			if e := n.capture(ctx, &m, data, true); e != nil {
				t.Fatal(e)
			}
			original, e := pinUpdateTree(stage)
			if e != nil {
				t.Fatal(e)
			}
			defer original.Close()
			if e = n.publishRestoreStage(ctx, &m, stage, original); e == nil {
				t.Fatal("post-proof mutation was adopted")
			}
			var saved updateManifest
			if e = json.Unmarshal(durable, &saved); e != nil {
				t.Fatal(e)
			}
			if saved.Done["data:stage-prepare"] || saved.RestoreStage != stage {
				t.Fatal("mutation entered ready inventory or lost retained authority")
			}
			if _, e = os.Stat(m.RestoreDir); !os.IsNotExist(e) {
				t.Fatal("mutation published")
			}
		})
	}
}

func TestUpdateNativeRestoreRejectsSameIdentityLegacyMetadataRewrite(t *testing.T) {
	ctx := context.Background()
	base := t.TempDir()
	allowNativeUpdateFixtureOwnerRestore(t, base)
	data := filepath.Join(base, "live")
	stage := filepath.Join(base, ".praxisrx-update-123456")
	checkpoint := filepath.Join(base, "checkpoint")
	for _, dir := range []string{data, stage, checkpoint, filepath.Join(data, "keys"), filepath.Join(checkpoint, "keys")} {
		if e := os.Mkdir(dir, 0700); e != nil {
			t.Fatal(e)
		}
	}
	for _, path := range []string{filepath.Join(data, "keys", "master.dpk"), filepath.Join(checkpoint, "keys", "master.dpk")} {
		os.WriteFile(path, []byte("original key authority"), 0600)
	}
	os.WriteFile(filepath.Join(stage, "clinic.db"), []byte("authenticated"), 0600)
	m := updateManifest{Plan: Plan{Runtime: Runtime{DataDir: data, StateDir: data}}, StateCheckpoint: checkpoint, RestoreDir: data + ".restore", Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
	var durable []byte
	n := &nativeUpdate{fixture: &updateNativeFixtureEffects{prepared: func(stage string) error {
		path := filepath.Join(stage, "keys", "master.dpk")
		before, e := os.Stat(path)
		if e != nil {
			return e
		}
		if e = os.WriteFile(path, []byte("foreign key authority"), 0600); e != nil {
			return e
		}
		after, e := os.Stat(path)
		if e != nil {
			return e
		}
		if !os.SameFile(before, after) {
			t.Fatal("fixture changed file identity")
		}
		return nil
	}}, saveFixture: func(_ context.Context, m *updateManifest) error { durable, _ = json.Marshal(m); return nil }}
	defer n.Close()
	for _, path := range []string{data, filepath.Join(data, "keys"), filepath.Join(data, "keys", "master.dpk"), checkpoint, filepath.Join(checkpoint, "keys"), filepath.Join(checkpoint, "keys", "master.dpk")} {
		info, e := os.Stat(path)
		if e != nil {
			t.Fatal(e)
		}
		if e = n.capture(ctx, &m, path, info.IsDir()); e != nil {
			t.Fatal(e)
		}
	}
	if e := n.publishRestoreStage(ctx, &m, stage); e == nil {
		t.Fatal("same-identity legacy authority rewrite was published")
	}
	var saved updateManifest
	if e := json.Unmarshal(durable, &saved); e != nil {
		t.Fatal(e)
	}
	if saved.Done["data:stage-prepare"] {
		t.Fatal("foreign authority entered durable ready inventory")
	}
	if _, e := os.Stat(m.RestoreDir); !os.IsNotExist(e) {
		t.Fatal("foreign authority published")
	}
}
