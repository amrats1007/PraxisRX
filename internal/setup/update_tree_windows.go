//go:build windows

package setup

import (
	"errors"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"sort"
)

// Child handles deny writes. Windows requires closing children around parent
// rename; exact root-handle custody spans that effect, then every child identity,
// byte digest and name set is rechecked before the dataset can be committed.
type updateTree struct {
	root   string
	nodes  []*updateObject
	names  map[string][]string
	hashes map[string]string
}

func pinUpdateTree(root string) (_ *updateTree, err error) {
	t := &updateTree{root: root, names: map[string][]string{}, hashes: map[string]string{}}
	defer func() {
		if err != nil {
			t.Close()
		}
	}()
	err = filepath.WalkDir(root, func(path string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if e = RejectReparse(path); e != nil {
			return e
		}
		ptr, e := windows.UTF16PtrFromString(path)
		if e != nil {
			return e
		}
		share := uint32(windows.FILE_SHARE_READ | windows.FILE_SHARE_DELETE)
		if d.IsDir() || d.Name() == ".instance.lock" {
			share |= windows.FILE_SHARE_WRITE
		}
		h, e := windows.CreateFile(ptr, windows.GENERIC_READ|windows.READ_CONTROL, share, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if e != nil {
			return e
		}
		o := &updateObject{file: os.NewFile(uintptr(h), path)}
		if e = o.capture(path, d.IsDir()); e != nil {
			o.Close()
			return e
		}
		t.nodes = append(t.nodes, o)
		if !d.IsDir() {
			hash, e := o.Digest()
			if e != nil {
				return e
			}
			t.hashes[path] = hash
		}
		if d.IsDir() {
			names, e := updateTreeNames(path)
			if e != nil {
				return e
			}
			t.names[path] = names
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return t, t.Verify()
}
func updateTreeNames(path string) ([]string, error) {
	entries, e := os.ReadDir(path)
	if e != nil {
		return nil, e
	}
	names := make([]string, len(entries))
	for i, d := range entries {
		names[i] = d.Name()
	}
	sort.Strings(names)
	return names, nil
}
func (t *updateTree) Verify() error {
	for _, o := range t.nodes {
		if e := o.Verify(); e != nil {
			return e
		}
		if o.entry.Directory {
			names, e := updateTreeNames(o.entry.Path)
			if e != nil {
				return e
			}
			old := t.names[o.entry.Path]
			if len(names) != len(old) {
				return errors.New("update dataset acquired unexpected children")
			}
			for i := range names {
				if names[i] != old[i] {
					return errors.New("update dataset names changed")
				}
			}
		}
	}
	return nil
}
func (t *updateTree) Rebase(source, destination string) error {
	t.Close()
	next, e := pinUpdateTree(destination)
	if e != nil {
		return e
	}
	if len(next.nodes) != len(t.nodes) {
		next.Close()
		return errors.New("published dataset inventory differs")
	}
	for i, old := range t.nodes {
		rel, e := filepath.Rel(source, old.entry.Path)
		if e != nil {
			next.Close()
			return e
		}
		current := next.nodes[i]
		if current.entry.Path != filepath.Join(destination, rel) || !sameUpdateObject(old.entry, current.entry) || old.security != current.security || t.hashes[old.entry.Path] != next.hashes[current.entry.Path] {
			next.Close()
			return errors.New("published dataset identity, bytes or authority changed")
		}
	}
	*t = *next
	return t.Verify()
}
func (t *updateTree) Close() {
	if t == nil {
		return
	}
	for _, o := range t.nodes {
		o.Close()
	}
}
