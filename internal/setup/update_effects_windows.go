//go:build windows

package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"unsafe"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

func createUpdateDirectory(path, descriptor string) error {
	sd, e := windows.SecurityDescriptorFromString(descriptor)
	if e != nil {
		return e
	}
	sa := windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), SecurityDescriptor: sd}
	ptr, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return e
	}
	return windows.CreateDirectory(ptr, &sa)
}

func updateApplySecurity(path, descriptor string) error {
	if descriptor == "verified-volume-without-acls" {
		acl, e := updateVolumeHasACL(path)
		if e != nil {
			return e
		}
		if acl {
			return errors.New("restored volume authority differs")
		}
		return nil
	}
	sd, e := windows.SecurityDescriptorFromString(descriptor)
	if e != nil {
		return e
	}
	owner, _, e := sd.Owner()
	if e != nil {
		return e
	}
	acl, _, e := sd.DACL()
	if e != nil {
		return e
	}
	control, _, e := sd.Control()
	if e != nil {
		return e
	}
	flags := windows.SECURITY_INFORMATION(windows.OWNER_SECURITY_INFORMATION | windows.DACL_SECURITY_INFORMATION)
	if control&windows.SE_DACL_PROTECTED != 0 {
		flags |= windows.PROTECTED_DACL_SECURITY_INFORMATION
	} else {
		flags |= windows.UNPROTECTED_DACL_SECURITY_INFORMATION
	}
	return windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, flags, owner, nil, acl, nil)
}

func (n *nativeUpdate) Step(ctx context.Context, m *updateManifest, step string) error {
	switch step {
	case "stage":
		return n.stage(ctx, m)
	case "freeze-stop":
		return n.freezeStop(ctx, m)
	case "export-checkpoint":
		return n.checkpoint(ctx, m)
	case "maintenance":
		return n.Save(ctx, m)
	case "publish":
		return n.publish(ctx, m)
	case "start-verify":
		if e := n.verifyPublished(ctx, m, false); e != nil {
			return e
		}
		if _, ok := m.Services["PraxisRXStorageGuard"]; ok {
			if e := n.startUpdateService(ctx, m, "PraxisRXStorageGuard"); e != nil {
				return e
			}
		}
		if e := n.startUpdateService(ctx, m, "PraxisRX"); e != nil {
			return e
		}
		if n.fixture != nil {
			return n.fixture.ready(ctx, m)
		}
		return waitUpdateReady(ctx, m)
	case "commit":
		return n.verifyPublished(ctx, m, false)
	case "finish":
		if !m.CommitDurable {
			return errors.New("update finish requires durable commit")
		}
		if e := n.verifyPublished(ctx, m, false); e != nil {
			return e
		}
		if e := n.restoreServices(ctx, m); e != nil {
			return e
		}
		return n.finish(ctx, m)
	case "rollback-stop":
		return n.rollbackStop(ctx, m)
	case "rollback-files":
		return n.rollbackFiles(ctx, m)
	case "rollback-data":
		return n.rollbackData(ctx, m)
	case "rollback-commit":
		if e := n.verifyPublished(ctx, m, true); e != nil {
			return e
		}
		if m.Intent["start-verify"] && !m.Done["rollback-data"] {
			return errors.New("target launch requires complete checkpoint restore")
		}
		return requireRestoredSourceSchema(ctx, m.Plan.Runtime.DataDir, m.Source.SchemaVersion)
	case "restore-service-state":
		return n.restoreServices(ctx, m)
	case "rollback-finish":
		if !m.RollbackCommitted {
			return errors.New("rollback finish requires durable boundary")
		}
		if m.Services["PraxisRX"].Running {
			var e error
			if n.fixture != nil {
				e = n.fixture.ready(ctx, m)
			} else {
				e = (NativeEffects{}).WaitReady(ctx, m.Plan)
			}
			if e != nil {
				return e
			}
		}
		return n.finish(ctx, m)
	default:
		return errors.New("unknown native update step")
	}
}

func (n *nativeUpdate) capture(ctx context.Context, m *updateManifest, path string, directory bool) error {
	o, e := openUpdateObject(path, directory, false)
	if e != nil {
		return e
	}
	defer o.Close()
	if old, ok := m.Objects[path]; ok && !sameUpdateObject(old, o.entry) {
		return errors.New("update owned object was substituted")
	}
	m.Objects[path] = o.entry
	if _, ok := m.Hashes["acl:"+path]; !ok {
		m.Hashes["acl:"+path] = o.security
	}
	if !directory {
		hash, e := o.Digest()
		if e != nil {
			return e
		}
		if old, ok := m.Hashes[path]; ok && old != hash {
			return errors.New("update owned file bytes changed")
		}
		m.Hashes[path] = hash
	}
	return nil
}

func (n *nativeUpdate) mkdir(ctx context.Context, m *updateManifest, path, security string) error {
	if old, ok := m.Objects[path]; ok {
		o, e := openUpdateObject(path, true, false)
		if e != nil {
			return e
		}
		defer o.Close()
		if old != o.entry {
			return errors.New("update directory was substituted")
		}
		return nil
	}
	if _, e := os.Lstat(path); e == nil {
		return errors.New("update refuses existing directory without exact receipt authority")
	} else if !os.IsNotExist(e) {
		return e
	}
	return n.artifact(ctx, m, "mkdir:"+path, func() error {
		var e error
		if n.fixture != nil {
			e = os.Mkdir(path, 0700)
		} else {
			if inside(m.Plan.Runtime.BackupDir, path) {
				var acl bool
				acl, e = updateVolumeHasACL(path)
				if e != nil {
					return e
				}
				if !acl {
					e = os.Mkdir(path, 0700)
				} else {
					e = makeUpdateDirectory(path, security)
				}
			} else {
				e = makeUpdateDirectory(path, security)
			}
		}
		if e != nil {
			return e
		}
		return n.capture(ctx, m, path, true)
	})
}

func (n *nativeUpdate) writeNew(ctx context.Context, m *updateManifest, path string, raw []byte, security string, destinationCreation ...platform.UninstallEntry) error {
	if old, ok := m.Objects[path]; ok {
		o, e := openUpdateObject(path, false, false)
		if e != nil {
			return e
		}
		defer o.Close()
		b, e := o.Read(platform.SetupPermissionRepairReadLimit)
		if e != nil {
			return e
		}
		if old != o.entry || !bytes.Equal(b, raw) {
			return errors.New("staged update bytes or identity changed")
		}
		return nil
	}
	return n.artifact(ctx, m, "write:"+path, func() error {
		if e := RejectReparse(path); e != nil {
			return e
		}
		f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if e != nil {
			return e
		}
		if _, e = f.Write(raw); e != nil {
			f.Close()
			return e
		}
		if e = f.Sync(); e != nil {
			f.Close()
			return e
		}
		// NTFS may retain the creation timestamp of a recently vacated target
		// name. Preserve that authenticated timestamp on our exclusively created
		// stage BEFORE recording its identity; rename still requires exact identity.
		if len(destinationCreation) > 0 {
			entry := destinationCreation[0]
			time := windows.Filetime{HighDateTime: entry.CreationTimeHigh, LowDateTime: entry.CreationTimeLow}
			if e = windows.SetFileTime(windows.Handle(f.Fd()), &time, nil, nil); e != nil {
				f.Close()
				return e
			}
			if e = f.Sync(); e != nil {
				f.Close()
				return e
			}
		}
		if e = f.Close(); e != nil {
			return e
		}
		if security != "" {
			if e = updateApplySecurity(path, security); e != nil {
				return e
			}
		}
		return n.capture(ctx, m, path, false)
	})
}

func (n *nativeUpdate) stage(ctx context.Context, m *updateManifest) error {
	if e := updateSpaceAvailable(m, n.payload); e != nil {
		return e
	}
	if e := n.mkdir(ctx, m, m.StageDir, ""); e != nil {
		return e
	}
	for _, name := range []string{"clinic-server.exe", "release.json", "third-party-notices.txt"} {
		original := filepath.Join(m.Plan.AppDir, name)
		if e := n.capture(ctx, m, original, false); e != nil {
			return e
		}
		if e := n.writeNew(ctx, m, filepath.Join(m.StageDir, name), n.payload[name], m.Hashes["acl:"+original], m.Objects[original]); e != nil {
			return e
		}
	}
	if e := n.artifact(ctx, m, "descriptor:target", func() error {
		executable := filepath.Join(m.StageDir, "clinic-server.exe")
		pin, e := openUpdateObject(executable, false, false)
		if e != nil {
			return e
		}
		defer pin.Close()
		raw, e := pin.Read(platform.SetupPermissionRepairReadLimit)
		if e != nil {
			return e
		}
		if updateHash(raw) != m.Target.SHA256 {
			return errors.New("staged executable digest differs")
		}
		p := m.Plan
		p.Executable = executable
		cmd := serverCommand(ctx, p, []string{"release-info"}, "")
		var output boundedOutput
		cmd.Stdout = &output
		if n.fixture != nil {
			var raw []byte
			raw, e = n.fixture.run(ctx, p, []string{"release-info"})
			output.Write(raw)
		} else {
			e = cmd.Run()
		}
		if e != nil {
			return errors.New("staged release descriptor could not be read")
		}
		var descriptor platform.ReleaseDescriptor
		if e = decodeRepairJSON(output.Bytes(), &descriptor, true); e != nil {
			return e
		}
		want := platform.ReleaseDescriptor{Version: m.Target.Version, Architecture: m.Target.Architecture, SchemaVersion: m.Target.SchemaVersion, MinSchemaVersion: m.Target.MinSchemaVersion, MaxSchemaVersion: m.Target.MaxSchemaVersion, UpdateProtocol: m.Target.UpdateProtocol}
		if descriptor != want {
			return errors.New("staged release descriptor differs from target metadata")
		}
		return nil
	}); e != nil {
		return e
	}
	// The existing client package is public clinic/root configuration; preserve
	// its bytes. Future client tool replacement needs a separately reviewed build.
	return nil
}

func (n *nativeUpdate) checkpoint(ctx context.Context, m *updateManifest) error {
	for _, p := range []string{filepath.Dir(filepath.Dir(m.BackupArchive)), filepath.Dir(m.BackupArchive)} {
		if p == filepath.Dir(filepath.Dir(m.BackupArchive)) {
			if _, e := os.Lstat(p); e == nil {
				continue
			}
		}
		if e := n.mkdir(ctx, m, p, ""); e != nil {
			return e
		}
	}
	if !m.Done["archive:export"] {
		if _, e := os.Lstat(m.BackupArchive); e == nil {
			return errors.New("checkpoint archive already exists without completed export proof")
		} else if !os.IsNotExist(e) {
			return e
		}
		if n.instance != nil {
			n.instance.Close()
			n.instance = nil
		}
		if e := n.artifact(ctx, m, "archive:export", func() error {
			args := []string{"export", "--config", m.Plan.ConfigFile, "--out", m.BackupArchive}
			var e error
			if n.fixture != nil {
				_, e = n.fixture.run(ctx, m.Plan, args)
			} else {
				e = (NativeEffects{}).RunServer(ctx, m.Plan, args, "")
			}
			if e != nil {
				return e
			}
			if e := n.capture(ctx, m, m.BackupArchive, false); e != nil {
				return e
			}
			m.ArchiveSHA256 = m.Hashes[m.BackupArchive]
			return nil
		}); e != nil {
			return e
		}
	}
	if e := n.acquire(ctx, m); e != nil {
		return e
	}
	if e := n.capture(ctx, m, m.BackupArchive, false); e != nil {
		return e
	}
	if e := platform.VerifyLocalUpdateArchive(ctx, m.BackupArchive, m.Plan.Runtime.StateDir, n.fixture != nil && n.fixture.development); e != nil {
		return e
	}
	if e := n.mkdir(ctx, m, m.StateCheckpoint, ""); e != nil {
		return e
	}
	if e := n.captureState(ctx, m); e != nil {
		return e
	}
	data, e := openUpdateObject(m.Plan.Runtime.DataDir, true, false)
	if e != nil {
		return e
	}
	m.Hashes["acl:"+m.Plan.Runtime.DataDir] = data.security
	m.Objects[m.Plan.Runtime.DataDir] = data.entry
	data.Close()
	return n.Save(ctx, m)
}

func (n *nativeUpdate) acquire(ctx context.Context, m *updateManifest) error {
	if n.instance != nil {
		return nil
	}
	lock, e := acquireUninstallInstanceLock(ctx, m.Plan.Runtime.DataDir, &uninstallManifest{Intent: map[string]bool{}})
	if e == nil {
		n.instance = lock
	}
	return e
}

func (n *nativeUpdate) captureState(ctx context.Context, m *updateManifest) error {
	roots := []platform.UninstallRoot{}
	for _, name := range []string{"keys", "tls"} {
		roots = append(roots, platform.UninstallRoot{Path: filepath.Join(m.Plan.Runtime.StateDir, name), Private: n.fixture == nil})
	}
	bootstrap := filepath.Join(m.Plan.Runtime.StateDir, "bootstrap.token")
	if _, e := os.Lstat(bootstrap); e == nil {
		roots = append(roots, platform.UninstallRoot{Path: bootstrap, Private: n.fixture == nil})
	} else if !os.IsNotExist(e) {
		return e
	}
	pin, e := platform.PinUninstallFiles(ctx, roots)
	if e != nil {
		return e
	}
	defer pin.Close()
	entries := pin.Entries()
	sort.Slice(entries, func(i, j int) bool { return len(entries[i].Path) < len(entries[j].Path) })
	for _, entry := range entries {
		rel, e := filepath.Rel(m.Plan.Runtime.StateDir, entry.Path)
		if e != nil {
			return e
		}
		dest := filepath.Join(m.StateCheckpoint, rel)
		if entry.Directory {
			if e = n.capture(ctx, m, entry.Path, true); e != nil {
				return e
			}
			if e = n.mkdir(ctx, m, dest, ""); e != nil {
				return e
			}
			continue
		}
		statePlan := m.Plan
		if statePlan.Runtime.StateDir == statePlan.Runtime.DataDir {
			statePlan.Runtime.DataDir = filepath.Join(statePlan.Runtime.DataDir, ".never-live")
		}
		if !uninstallOwnedObject(statePlan, entry) {
			return errors.New("update checkpoint found unrecognized protected state")
		}
		raw, e := pin.ReadFile(ctx, entry.Path, 16<<20)
		if e != nil {
			return e
		}
		if e = n.capture(ctx, m, entry.Path, false); e != nil {
			return e
		}
		if e = n.writeNew(ctx, m, dest, raw, ""); e != nil {
			return e
		}
	}
	return nil
}

func (n *nativeUpdate) rename(ctx context.Context, m *updateManifest, source, destination, key string) error {
	if m.Done[key] {
		return nil
	}
	original, ok := m.Objects[source]
	if !ok {
		if dest, ok := m.Objects[destination]; ok && m.Done[key] {
			o, e := openUpdateObject(destination, dest.Directory, false)
			if e != nil {
				return e
			}
			defer o.Close()
			if dest != o.entry {
				return errors.New("renamed update destination changed")
			}
			return nil
		}
		return errors.New("rename source has no exact owned identity")
	}
	m.Intent[key] = true
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	if _, e := os.Lstat(source); os.IsNotExist(e) {
		o, e := openUpdateObject(destination, original.Directory, false)
		if e != nil {
			return e
		}
		defer o.Close()
		if !sameUpdateObject(original, o.entry) {
			return errors.New("interrupted update rename destination was substituted")
		}
		m.Objects[destination] = o.entry
		delete(m.Objects, source)
		remapUpdateDescendants(m, source, destination)
		if hash, ok := m.Hashes[source]; ok {
			m.Hashes[destination] = hash
		}
		m.Done[key] = true
		return n.Save(ctx, m)
	} else if e != nil {
		return e
	}
	o, e := openUpdateObject(source, original.Directory, true)
	if e != nil {
		return e
	}
	defer o.Close()
	if o.entry != original {
		return errors.New("update rename source was substituted")
	}
	if !original.Directory {
		raw, e := o.Read(platform.SetupPermissionRepairReadLimit)
		if e != nil {
			return e
		}
		if updateHash(raw) != m.Hashes[source] {
			return errors.New("update rename source bytes changed")
		}
	}
	if e = o.Rename(destination); e != nil {
		return e
	}
	if original.Directory {
		remapUpdateDescendants(m, source, destination)
	}
	m.Objects[destination] = o.entry
	delete(m.Objects, source)
	if hash, ok := m.Hashes[source]; ok {
		m.Hashes[destination] = hash
	}
	m.Done[key] = true
	return n.Save(ctx, m)
}

func remapUpdateDescendants(m *updateManifest, source, destination string) {
	for path, entry := range m.Objects {
		if path != source && inside(source, path) {
			rel, e := filepath.Rel(source, path)
			if e != nil {
				continue
			}
			next := filepath.Join(destination, rel)
			entry.Path = next
			m.Objects[next] = entry
			delete(m.Objects, path)
			if hash, ok := m.Hashes[path]; ok {
				m.Hashes[next] = hash
			}
		}
	}
}

func (n *nativeUpdate) publish(ctx context.Context, m *updateManifest) error {
	if e := n.acquire(ctx, m); e != nil {
		return e
	}
	if !m.Done["export-checkpoint"] || m.ArchiveSHA256 == "" {
		return errors.New("publication requires verified checkpoint")
	}
	for _, name := range []string{"clinic-server.exe", "release.json", "third-party-notices.txt"} {
		destination := filepath.Join(m.Plan.AppDir, name)
		if e := n.rename(ctx, m, destination, destination+".rollback-"+m.ID, "publish:old:"+name); e != nil {
			return e
		}
		if e := n.rename(ctx, m, filepath.Join(m.StageDir, name), destination, "publish:new:"+name); e != nil {
			return e
		}
	}
	return n.verifyPublished(ctx, m, false)
}

func (n *nativeUpdate) verifyPublished(ctx context.Context, m *updateManifest, old bool) error {
	expected := m.Target
	if old {
		expected = m.Source
	}
	pin, e := openUpdateObject(m.Plan.Executable, false, false)
	if e != nil {
		return e
	}
	defer pin.Close()
	if entry, ok := m.Objects[m.Plan.Executable]; ok && entry != pin.entry {
		return errors.New("published clinic executable identity was substituted")
	}
	raw, e := pin.Read(platform.SetupPermissionRepairReadLimit)
	if e != nil {
		return e
	}
	if !strings.EqualFold(updateHash(raw), expected.SHA256) {
		return errors.New("published clinic executable digest differs")
	}
	if e = validateUpdatePE(raw, expected.Architecture); e != nil {
		return e
	}
	release, e := n.readOwned(ctx, filepath.Join(m.Plan.AppDir, "release.json"), 1<<20)
	if e != nil {
		return e
	}
	var r UpdateRelease
	if decodeRepairJSON(release, &r, false) != nil || r.Version != expected.Version || !strings.EqualFold(r.SHA256, expected.SHA256) || r.Architecture != expected.Architecture {
		return errors.New("published clinic release metadata differs")
	}
	return nil
}

func (n *nativeUpdate) rollbackFiles(ctx context.Context, m *updateManifest) error {
	if m.CommitDurable || m.RollbackCommitted {
		return errors.New("cannot restore files after a durable boundary")
	}
	if n.instance == nil && m.Done["export-checkpoint"] {
		if e := n.acquire(ctx, m); e != nil {
			return e
		}
	}
	for _, name := range []string{"clinic-server.exe", "release.json", "third-party-notices.txt"} {
		destination := filepath.Join(m.Plan.AppDir, name)
		saved := destination + ".rollback-" + m.ID
		if !m.Intent["publish:old:"+name] {
			continue
		}
		// Reconcile a forward rename interrupted before its completion record.
		if !m.Done["publish:old:"+name] {
			if _, e := os.Lstat(saved); os.IsNotExist(e) {
				continue
			}
			if e := n.rename(ctx, m, destination, saved, "publish:old:"+name); e != nil {
				return e
			}
		}
		if m.Intent["publish:new:"+name] && !m.Done["publish:new:"+name] {
			stage := filepath.Join(m.StageDir, name)
			if _, e := os.Lstat(stage); os.IsNotExist(e) {
				if e := n.rename(ctx, m, stage, destination, "publish:new:"+name); e != nil {
					return e
				}
			}
		}
		if m.Done["publish:new:"+name] && !m.Done["rollback:new:"+name] {
			if e := n.rename(ctx, m, destination, destination+".failed-"+m.ID, "rollback:new:"+name); e != nil {
				return e
			}
		}
		if e := n.rename(ctx, m, saved, destination, "rollback:old:"+name); e != nil {
			return e
		}
	}
	return nil
}

func (n *nativeUpdate) rollbackData(ctx context.Context, m *updateManifest) error {
	if m.CommitDurable || m.RollbackCommitted {
		return errors.New("cannot restore data after durable commit")
	}
	if !m.Done["export-checkpoint"] || m.ArchiveSHA256 == "" {
		return errors.New("checkpoint authority missing for attempted target startup")
	}
	if e := n.capture(ctx, m, m.BackupArchive, false); e != nil {
		return e
	}
	if !m.Done["data:restored"] {
		if e := n.artifact(ctx, m, "data:restored", func() error {
			if m.RestoreStage != "" {
				return n.resumeRestorePublication(ctx, m)
			}
			return platform.RestoreLocalUpdateArchiveWithPublisher(ctx, m.BackupArchive, m.RestoreDir, m.StateCheckpoint, n.fixture != nil && n.fixture.development, func(proof platform.LocalUpdatePublication) error { return n.publishVerifiedRestoreStage(ctx, m, proof) })
		}); e != nil {
			return e
		}
	}
	if n.restoredTree == nil {
		if m.Intent["data:restored-renamed"] && !m.Done["data:restored-renamed"] {
			if e := n.rename(ctx, m, m.RestoreDir, m.Plan.Runtime.DataDir, "data:restored-renamed"); e != nil {
				return e
			}
		}
		root := m.RestoreDir
		if m.Done["data:restored-renamed"] {
			root = m.Plan.Runtime.DataDir
		} else if m.Intent["data:restored-renamed"] {
			if _, e := os.Lstat(root); os.IsNotExist(e) {
				root = m.Plan.Runtime.DataDir
			}
		}
		tree, e := verifiedUpdateTree(m, root)
		if e != nil {
			return e
		}
		n.restoredTree = tree
		if e = n.Save(ctx, m); e != nil {
			return e
		}
	}
	if n.instance != nil {
		n.instance.Close()
		n.instance = nil
	}
	if !m.Done["data:failed-renamed"] {
		if n.dataCustody != nil {
			n.dataCustody.Close()
			n.dataCustody = nil
		}
		if e := n.rename(ctx, m, m.Plan.Runtime.DataDir, m.FailedDataDir, "data:failed-renamed"); e != nil {
			return e
		}
	}
	if n.restoredTree.root != m.Plan.Runtime.DataDir {
		if e := n.restoredTree.Verify(); e != nil {
			return e
		}
		n.restoredTree.Close()
	}
	if e := n.rename(ctx, m, m.RestoreDir, m.Plan.Runtime.DataDir, "data:restored-renamed"); e != nil {
		return e
	}
	if n.restoredTree.root != m.Plan.Runtime.DataDir {
		if e := n.restoredTree.Rebase(m.RestoreDir, m.Plan.Runtime.DataDir); e != nil {
			return e
		}
	}
	if e := n.acquire(ctx, m); e != nil {
		return e
	}
	if m.Plan.Runtime.StateDir != m.Plan.Runtime.DataDir {
		if e := n.restoreState(ctx, m, m.Plan.Runtime.StateDir); e != nil {
			return e
		}
	}
	return requireRestoredSourceSchema(ctx, m.Plan.Runtime.DataDir, m.Source.SchemaVersion)
}

func (n *nativeUpdate) restoreState(ctx context.Context, m *updateManifest, destination string) error {
	return filepath.WalkDir(m.StateCheckpoint, func(path string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if path == m.StateCheckpoint {
			return nil
		}
		rel, e := filepath.Rel(m.StateCheckpoint, path)
		if e != nil {
			return e
		}
		target := filepath.Join(destination, rel)
		if d.IsDir() {
			if _, e := os.Lstat(target); os.IsNotExist(e) {
				return makeUpdateDirectory(target, m.Hashes["acl:"+filepath.Join(m.Plan.Runtime.StateDir, rel)])
			}
			return nil
		}
		raw, e := n.readOwned(ctx, path, 16<<20)
		if e != nil {
			return e
		}
		if updateHash(raw) != m.Hashes[path] {
			return errors.New("original state checkpoint changed")
		}
		key := "state:restore:" + target
		return n.artifact(ctx, m, key, func() error {
			if e := RejectReparse(target); e != nil {
				return e
			}
			if e := atomicWrite(target, raw, true, func(string) error { return RejectReparse(target) }); e != nil {
				return e
			}
			return updateApplySecurity(target, m.Hashes["acl:"+filepath.Join(m.Plan.Runtime.StateDir, rel)])
		})
	})
}

func (n *nativeUpdate) finish(ctx context.Context, m *updateManifest) error {
	if m.CommitDurable == m.RollbackCommitted {
		return errors.New("release requires exactly one durable boundary")
	}
	if e := n.captureRetainedHistory(ctx, m); e != nil {
		return e
	}
	if n.instance != nil {
		if e := n.instance.Close(); e != nil {
			return e
		}
		n.instance = nil
	}
	if n.restoredTree != nil {
		if e := n.restoredTree.Verify(); e != nil {
			return e
		}
		n.restoredTree.Close()
		n.restoredTree = nil
	}
	m.Phase = "released"
	if m.RollbackCommitted {
		m.TargetVersion = m.Source.Version
		m.TargetSHA256 = m.Source.SHA256
	}
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	var j journal
	if e := decodeRepairJSON(m.OriginalJournal, &j, true); e != nil {
		return e
	}
	j.RecoveryBinding = m.RecoveryBinding
	j.ActiveUpdateID = ""
	if m.CommitDurable {
		j.ReleaseSHA256 = m.Target.SHA256
	}
	raw, e := json.MarshalIndent(j, "", "  ")
	if e != nil {
		return e
	}
	if e = atomicWrite(m.Plan.JournalFile, raw, true, n.controlCheck); e != nil {
		return e
	}
	n.journalLast = bytes.Clone(raw)
	return nil
}
