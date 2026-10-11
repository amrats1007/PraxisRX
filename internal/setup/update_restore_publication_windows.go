//go:build windows

package setup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"os"
	"path/filepath"
	"sort"
)

func (n *nativeUpdate) publishVerifiedRestoreStage(ctx context.Context, m *updateManifest, proof platform.LocalUpdatePublication) error {
	tree, e := pinUpdateTree(proof.Path())
	if e != nil {
		return e
	}
	defer tree.Close()
	entries := make([]platform.LocalUpdatePublicationEntry, 0, len(tree.nodes))
	for _, o := range tree.nodes {
		info, e := o.file.Stat()
		if e != nil {
			return e
		}
		entries = append(entries, platform.LocalUpdatePublicationEntry{Path: o.entry.Path, Info: info, SHA256: tree.hashes[o.entry.Path]})
	}
	if e = proof.VerifyAgainst(entries); e != nil {
		return e
	}
	// These original authenticated file handles remain open through metadata
	// assembly and acquisition of the final tree handles; no fresh bytes replace
	// the archive's authenticated hashes at this custody handoff.
	return n.publishRestoreStage(ctx, m, proof.Path(), tree)
}

func (n *nativeUpdate) publishRestoreStage(ctx context.Context, m *updateManifest, stage string, originalTrees ...*updateTree) error {
	if m.RestoreStage != "" || !validUpdateRestoreStage(m.Plan, stage) {
		return errors.New("restore publisher received unrelated staged data")
	}
	if len(originalTrees) == 0 {
		initial, e := pinUpdateTree(stage)
		if e != nil {
			return e
		}
		defer initial.Close()
		originalTrees = []*updateTree{initial}
	}
	// Establish durable ownership immediately after authenticated custody and
	// before metadata assembly. An early preparation failure remains named and
	// evidenced for inspection; it is never mistaken for publish-ready output.
	m.RestoreStage = stage
	m.Intent["data:stage-prepare"] = true
	for _, initial := range originalTrees {
		for _, o := range initial.nodes {
			m.Objects[o.entry.Path] = o.entry
			if hash, ok := initial.hashes[o.entry.Path]; ok {
				m.Hashes[o.entry.Path] = hash
			}
		}
	}
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	if n.fixture != nil && n.fixture.prepare != nil {
		if e := n.fixture.prepare(stage); e != nil {
			return e
		}
	}
	for _, initial := range originalTrees {
		if e := initial.Verify(); e != nil {
			return e
		}
	}
	created := map[string]platform.UninstallEntry{}
	createdHashes := map[string]string{}
	if e := setNewUpdateDirectoryCreation(stage, m.Objects[m.Plan.Runtime.DataDir]); e != nil {
		return e
	}
	if e := filepath.WalkDir(stage, func(path string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if e = RejectReparse(path); e != nil {
			return e
		}
		return updateApplySecurity(path, m.Hashes["acl:"+m.Plan.Runtime.DataDir])
	}); e != nil {
		return e
	}
	if m.Plan.Runtime.StateDir == m.Plan.Runtime.DataDir {
		if e := n.copyCheckpointStateToStage(ctx, m, stage, created, createdHashes); e != nil {
			return e
		}
	}
	lock, e := os.OpenFile(filepath.Join(stage, ".instance.lock"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	defer lock.Close()
	if e = lock.Sync(); e != nil {
		return e
	}
	lockObject := &updateObject{file: lock}
	if e = lockObject.capture(filepath.Join(stage, ".instance.lock"), false); e != nil {
		return e
	}
	created[lockObject.entry.Path] = lockObject.entry
	createdHashes[lockObject.entry.Path] = updateHash(nil)
	if n.fixture != nil && n.fixture.prepared != nil {
		if e = n.fixture.prepared(stage); e != nil {
			return e
		}
	}
	tree, e := pinUpdateTree(stage)
	if e != nil {
		return e
	}
	defer func() {
		if tree != nil {
			tree.Close()
		}
	}()
	finalByPath := map[string]*updateObject{}
	for _, o := range tree.nodes {
		finalByPath[o.entry.Path] = o
	}
	allowed := map[string]bool{}
	for path, entry := range created {
		allowed[path] = true
		if finalByPath[path] == nil || finalByPath[path].entry != entry || !entry.Directory && tree.hashes[path] != createdHashes[path] {
			return errors.New("assembled state identity changed before publication")
		}
	}
	for _, originalTree := range originalTrees {
		for _, original := range originalTree.nodes {
			before := original.entry
			allowed[before.Path] = true
			if e := original.capture(before.Path, before.Directory); e != nil {
				return e
			}
			expected := before
			if before.Path == stage {
				source := m.Objects[m.Plan.Runtime.DataDir]
				expected.CreationTimeHigh = source.CreationTimeHigh
				expected.CreationTimeLow = source.CreationTimeLow
			}
			if expected != original.entry {
				return errors.New("authenticated archive object identity changed during metadata assembly")
			}
			final := finalByPath[before.Path]
			if final == nil || final.entry != original.entry || final.security != original.security || (!before.Directory && tree.hashes[before.Path] != originalTree.hashes[before.Path]) {
				return errors.New("authenticated archive custody was not preserved into publication inventory")
			}
		}
	}
	if len(allowed) != len(finalByPath) {
		return errors.New("restore preparation acquired unknown children")
	}
	m.Done["data:stage-prepare"] = true
	m.Intent["data:checkpoint-publish"] = true
	for _, o := range tree.nodes {
		m.Objects[o.entry.Path] = o.entry
		if hash, ok := tree.hashes[o.entry.Path]; ok {
			m.Hashes[o.entry.Path] = hash
		}
	}
	if e = n.Save(ctx, m); e != nil {
		return e
	}
	// Windows cannot rename a directory with its children open. Root-handle
	// rename and immediate exact tree revalidation bridge this handoff.
	for _, original := range originalTrees {
		original.Close()
	}
	if e = lock.Close(); e != nil {
		return e
	}
	tree.Close()
	if e = n.rename(ctx, m, stage, m.RestoreDir, "data:checkpoint-publish"); e != nil {
		return e
	}
	if e = tree.Rebase(stage, m.RestoreDir); e != nil {
		return e
	}
	n.restoredTree = tree
	// Retain the verified reopened handles until live publication.
	tree = nil
	return nil
}

func (n *nativeUpdate) resumeRestorePublication(ctx context.Context, m *updateManifest) error {
	if m.RestoreStage != "" && !m.Done["data:stage-prepare"] {
		return errors.New("restore stage preparation is incomplete; authenticated stage retained for inspection: " + m.RestoreStage)
	}
	if !validUpdateRestoreStage(m.Plan, m.RestoreStage) || !m.Intent["data:checkpoint-publish"] {
		return errors.New("restore publication has no durable stage binding")
	}
	if _, e := os.Lstat(m.RestoreStage); os.IsNotExist(e) {
		if e = n.rename(ctx, m, m.RestoreStage, m.RestoreDir, "data:checkpoint-publish"); e != nil {
			return e
		}
		tree, e := verifiedUpdateTree(m, m.RestoreDir)
		if e != nil {
			return e
		}
		n.restoredTree = tree
		return nil
	} else if e != nil {
		return e
	}
	tree, e := verifiedUpdateTree(m, m.RestoreStage)
	if e != nil {
		return e
	}
	defer func() {
		if tree != nil {
			tree.Close()
		}
	}()
	tree.Close()
	if e = n.rename(ctx, m, m.RestoreStage, m.RestoreDir, "data:checkpoint-publish"); e != nil {
		return e
	}
	if e = tree.Rebase(m.RestoreStage, m.RestoreDir); e != nil {
		return e
	}
	n.restoredTree = tree
	tree = nil
	return nil
}

func verifiedUpdateTree(m *updateManifest, root string) (*updateTree, error) {
	tree, e := pinUpdateTree(root)
	if e != nil {
		return nil, e
	}
	expected := 0
	for path := range m.Objects {
		if inside(root, path) {
			expected++
		}
	}
	if len(tree.nodes) != expected {
		tree.Close()
		return nil, errors.New("restored publication inventory differs from durable receipt")
	}
	for _, o := range tree.nodes {
		if m.Objects[o.entry.Path] != o.entry || !o.entry.Directory && m.Hashes[o.entry.Path] != tree.hashes[o.entry.Path] {
			tree.Close()
			return nil, errors.New("restored publication identity or bytes differ from durable receipt")
		}
	}
	return tree, nil
}

// The helper has already verified clinic.db and blobs. Legacy authority is
// copied byte-for-byte from the private checkpoint before first publication;
// this never regenerates a key, TLS material, package or recovery phrase.
func (n *nativeUpdate) copyCheckpointStateToStage(ctx context.Context, m *updateManifest, stage string, created map[string]platform.UninstallEntry, createdHashes map[string]string) error {
	var paths []string
	for path := range m.Objects {
		if path != m.StateCheckpoint && inside(m.StateCheckpoint, path) {
			paths = append(paths, path)
		}
	}
	sort.Slice(paths, func(i, j int) bool { return len(paths[i]) < len(paths[j]) })
	for _, path := range paths {
		rel, e := filepath.Rel(m.StateCheckpoint, path)
		if e != nil {
			return e
		}
		destination := filepath.Join(stage, rel)
		original := filepath.Join(m.Plan.Runtime.StateDir, rel)
		if m.Objects[path].Directory {
			if _, e := os.Lstat(destination); !os.IsNotExist(e) {
				return errors.New("legacy state destination already exists")
			}
			if e := makeUpdateDirectory(destination, m.Hashes["acl:"+original]); e != nil {
				return e
			}
			o, e := openUpdateObject(destination, true, false)
			if e != nil {
				return e
			}
			created[destination] = o.entry
			o.Close()
			continue
		}
		raw, e := n.readOwned(ctx, path, 16<<20)
		if e != nil {
			return e
		}
		if updateHash(raw) != m.Hashes[path] {
			return errors.New("state checkpoint digest changed")
		}
		createdHashes[destination] = m.Hashes[path]
		f, e := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if e != nil {
			return e
		}
		if _, e = f.Write(raw); e == nil {
			e = f.Sync()
		}
		if e == nil {
			o := &updateObject{file: f}
			e = o.capture(destination, false)
			if e == nil {
				created[destination] = o.entry
			}
		}
		closeErr := f.Close()
		if e != nil {
			return e
		}
		if closeErr != nil {
			return closeErr
		}
		if e := updateApplySecurity(destination, m.Hashes["acl:"+original]); e != nil {
			return e
		}
	}
	return nil
}
