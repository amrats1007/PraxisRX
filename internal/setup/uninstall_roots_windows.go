//go:build windows

package setup

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"strings"
)

type uninstallRootPin struct {
	handle windows.Handle
	entry  platform.UninstallEntry
}
type uninstallRootCustody struct {
	roots []platform.UninstallEntry
	pins  []uninstallRootPin
}

func pinUninstallRootCustody(ctx context.Context, paths []string, m *uninstallManifest) (_ *uninstallRootCustody, err error) {
	p := &uninstallRootCustody{}
	defer func() {
		if err != nil {
			p.Close()
		}
	}()
	seen := map[string]bool{}
	rootSeen := map[string]bool{}
	for _, root := range paths {
		if rootSeen[strings.ToLower(root)] {
			continue
		}
		rootSeen[strings.ToLower(root)] = true
		if _, e := os.Lstat(root); os.IsNotExist(e) && m != nil && m.Intent["file:"+root] {
			continue
		} else if e != nil {
			return nil, e
		}
		var chain []string
		for path := root; ; path = filepath.Dir(path) {
			chain = append(chain, path)
			if len(chain) > 64 {
				return nil, errors.New("uninstall ancestry exceeds bound")
			}
			if filepath.Dir(path) == path {
				break
			}
		}
		for i := len(chain) - 1; i >= 0; i-- {
			path := chain[i]
			if seen[strings.ToLower(path)] {
				continue
			}
			if e := ctx.Err(); e != nil {
				return nil, e
			}
			ptr, e := windows.UTF16PtrFromString(path)
			if e != nil {
				return nil, e
			}
			h, e := windows.CreateFile(ptr, windows.FILE_LIST_DIRECTORY|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT|windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
			if e != nil {
				return nil, e
			}
			var info windows.ByHandleFileInformation
			if e = windows.GetFileInformationByHandle(h, &info); e != nil {
				windows.CloseHandle(h)
				return nil, e
			}
			if info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 || (info.FileIndexHigh == 0 && info.FileIndexLow == 0) {
				windows.CloseHandle(h)
				return nil, errors.New("uninstall root/ancestor has unverifiable local authority")
			}
			if i == 0 {
				if e = uninstallCanonicalHandle(h, path); e != nil {
					windows.CloseHandle(h)
					return nil, e
				}
			}
			entry := platform.UninstallEntry{Path: path, VolumeSerialNumber: info.VolumeSerialNumber, FileIndexHigh: info.FileIndexHigh, FileIndexLow: info.FileIndexLow, CreationTimeHigh: info.CreationTime.HighDateTime, CreationTimeLow: info.CreationTime.LowDateTime, Directory: true}
			p.pins = append(p.pins, uninstallRootPin{handle: h, entry: entry})
			seen[strings.ToLower(path)] = true
		}
		for _, pin := range p.pins {
			if strings.EqualFold(root, pin.entry.Path) {
				p.roots = append(p.roots, pin.entry)
				break
			}
		}
	}
	return p, nil
}
func uninstallCanonicalHandle(h windows.Handle, path string) error {
	buffer := make([]uint16, 32768)
	n, e := windows.GetFinalPathNameByHandle(h, &buffer[0], uint32(len(buffer)), 0)
	if e != nil || n >= uint32(len(buffer)) {
		return fmt.Errorf("uninstall root canonical name is unavailable: %s: %v", path, e)
	}
	resolved := strings.TrimPrefix(windows.UTF16ToString(buffer[:n]), `\\?\`)
	if !strings.EqualFold(filepath.Clean(path), filepath.Clean(resolved)) {
		return errors.New("uninstall refuses aliased local roots")
	}
	return nil
}
func (p *uninstallRootCustody) Entries() []platform.UninstallEntry {
	return append([]platform.UninstallEntry(nil), p.roots...)
}
func (p *uninstallRootCustody) Verify(ctx context.Context) error {
	for _, pin := range p.pins {
		if e := ctx.Err(); e != nil {
			return e
		}
		var info windows.ByHandleFileInformation
		if e := windows.GetFileInformationByHandle(pin.handle, &info); e != nil {
			return e
		}
		entry := pin.entry
		if info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.VolumeSerialNumber != entry.VolumeSerialNumber || info.FileIndexHigh != entry.FileIndexHigh || info.FileIndexLow != entry.FileIndexLow || info.CreationTime.HighDateTime != entry.CreationTimeHigh || info.CreationTime.LowDateTime != entry.CreationTimeLow {
			return errors.New("uninstall root changed during confirmation")
		}
		for _, root := range p.roots {
			if strings.EqualFold(root.Path, entry.Path) {
				if e := uninstallCanonicalHandle(pin.handle, entry.Path); e != nil {
					return e
				}
				break
			}
		}
	}
	return nil
}
func (p *uninstallRootCustody) Close() {
	if p == nil {
		return
	}
	for _, pin := range p.pins {
		windows.CloseHandle(pin.handle)
	}
	p.pins = nil
}
func verifyUninstallAuthorityTransfer(expected, current []platform.UninstallEntry, m *uninstallManifest) error {
	present := map[string]platform.UninstallEntry{}
	for _, entry := range current {
		present[strings.ToLower(entry.Path)] = entry
	}
	for _, old := range expected {
		now, ok := present[strings.ToLower(old.Path)]
		if !ok {
			if m != nil && m.Intent["file:"+old.Path] {
				continue
			}
			return errors.New("uninstall authority disappeared during custody transfer")
		}
		if now != old {
			return errors.New("uninstall root/control identity changed during custody transfer")
		}
	}
	return nil
}
