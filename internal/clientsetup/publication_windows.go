//go:build windows

package clientsetup

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const receiptAuthorityName = "receipt.json"

var receiptSlotNames = [2]string{"receipt.0.json", "receipt.1.json"}

type receiptAuthority struct {
	Version        int       `json:"version"`
	ID             string    `json:"id"`
	Destination    string    `json:"destination"`
	SlotIdentities [2]string `json:"slot_identities"`
}
type nativeReceiptSlots struct {
	root      string
	authority receiptAuthority
}

func identityEntry(v platform.UninstallEntry) string {
	return fmt.Sprintf("%d:%d:%d:%d:%d", v.VolumeSerialNumber, v.FileIndexHigh, v.FileIndexLow, v.CreationTimeHigh, v.CreationTimeLow)
}
func pinnedIdentity(ctx context.Context, path string) (string, error) {
	p, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path}})
	if e != nil {
		return "", e
	}
	defer p.Close()
	entries := p.Entries()
	for _, v := range entries {
		if strings.EqualFold(v.Path, path) {
			return identityEntry(v), nil
		}
	}
	return "", errors.New("pinned identity not found")
}
func openNativeReceiptSlots(ctx context.Context, root, destination string) (*nativeReceiptSlots, error) {
	if e := verifyAuthority(root, false); e != nil {
		return nil, e
	}
	path := filepath.Join(root, receiptAuthorityName)
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
	if e != nil {
		return nil, e
	}
	defer pins.Close()
	b, e := pins.ReadFile(ctx, path, 16384)
	if e != nil {
		return nil, e
	}
	if e = rejectDuplicateKeys(b); e != nil {
		return nil, e
	}
	var a receiptAuthority
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if e = d.Decode(&a); e != nil {
		return nil, e
	}
	if d.Decode(new(any)) != io.EOF || a.Version != 1 || a.Destination != destination {
		return nil, errors.New("invalid client publication authority")
	}
	if _, e = uuid.Parse(a.ID); e != nil {
		return nil, e
	}
	for _, id := range a.SlotIdentities {
		if id == "" {
			return nil, errors.New("missing client receipt slot identity")
		}
	}
	return &nativeReceiptSlots{root: root, authority: a}, nil
}
func (s *nativeReceiptSlots) pin(ctx context.Context, i int) (*platform.UninstallFiles, string, error) {
	if i < 0 || i > 1 {
		return nil, "", errors.New("invalid receipt slot")
	}
	path := filepath.Join(s.root, receiptSlotNames[i])
	p, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
	if e != nil {
		return nil, "", e
	}
	v := p.Entries()
	if len(v) != 1 || identityEntry(v[0]) != s.authority.SlotIdentities[i] {
		p.Close()
		return nil, "", errors.New("client receipt slot was replaced")
	}
	return p, path, nil
}
func (s *nativeReceiptSlots) ReadSlot(ctx context.Context, i int) ([]byte, error) {
	p, path, e := s.pin(ctx, i)
	if e != nil {
		return nil, e
	}
	defer p.Close()
	return p.ReadFile(ctx, path, 65<<20)
}
func (s *nativeReceiptSlots) WriteSlot(ctx context.Context, i int, raw []byte) error {
	pins, path, e := s.pin(ctx, i)
	if e != nil {
		return e
	}
	defer pins.Close()
	p, _ := windows.UTF16PtrFromString(path)
	h, e := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return e
	}
	f := os.NewFile(uintptr(h), path)
	defer f.Close()
	if e = pins.Verify(ctx); e != nil {
		return e
	}
	if _, e = f.Write(raw); e != nil {
		return e
	}
	if e = f.Truncate(int64(len(raw))); e != nil {
		return e
	}
	return f.Sync()
}
func (n *Native) loadNativeReceipt(ctx context.Context) (*Receipt, error) {
	if e := n.recoverRetirements(ctx); e != nil {
		return nil, e
	}
	if _, e := os.Lstat(n.Root); os.IsNotExist(e) {
		if e = n.recoverReceiptBootstrap(ctx); e != nil {
			return nil, e
		}
		if _, e = os.Lstat(n.Root); os.IsNotExist(e) {
			return nil, nil
		}
	} else if e != nil {
		return nil, e
	}
	slots, e := openNativeReceiptSlots(ctx, n.Root, n.Root)
	if e != nil {
		return nil, e
	}
	r, _, _, e := loadReceiptSlots(ctx, slots)
	if e != nil {
		return nil, e
	}
	if r.InstallRoot != n.App {
		return nil, errors.New("client receipt belongs to a different installed architecture/location; use its installed tool")
	}
	return r, nil
}
func (n *Native) saveNativeReceipt(ctx context.Context, r *Receipt) error {
	if r.InstallRoot == "" {
		r.InstallRoot = n.App
	}
	if r.InstallRoot != n.App {
		return errors.New("client install location mismatch")
	}
	if _, e := os.Lstat(n.Root); os.IsNotExist(e) {
		return n.bootstrapReceipt(ctx, r)
	} else if e != nil {
		return e
	}
	slots, e := openNativeReceiptSlots(ctx, n.Root, n.Root)
	if e != nil {
		return e
	}
	return saveReceiptSlots(ctx, slots, r, false)
}
func (n *Native) bootstrapReceipt(ctx context.Context, r *Receipt) (result error) {
	b, e := json.Marshal(r)
	if e != nil {
		return e
	}
	if _, e = ParseReceipt(b); e != nil {
		return e
	}
	id := uuid.NewString()
	stage := n.Root + ".bootstrap-" + id
	// Random staging is exclusively new. Never take ownership of a preexisting directory.
	if _, e = os.Lstat(stage); !os.IsNotExist(e) {
		return errors.New("bootstrap staging already exists or cannot be inspected")
	}
	if e = protectedDir(stage, false); e != nil {
		return e
	}
	known := map[string]string{}
	discard := func() error { return discardCreatedReceiptStage(context.WithoutCancel(ctx), stage, known) }
	defer func() {
		if result != nil {
			result = errors.Join(result, discard())
		}
	}()
	a := receiptAuthority{Version: 1, ID: id, Destination: n.Root}
	for i, name := range receiptSlotNames {
		path := filepath.Join(stage, name)
		f, e := createOwnedFile(path, false)
		if e != nil {
			return e
		}
		if e = f.Close(); e != nil {
			return e
		}
		identity, e := pinnedIdentity(ctx, path)
		if e != nil {
			return e
		}
		known[name] = identity
		a.SlotIdentities[i] = identity
	}
	authority, _ := json.Marshal(a)
	path := filepath.Join(stage, receiptAuthorityName)
	f, e := createOwnedFile(path, false)
	if e != nil {
		return e
	}
	identity, e := pinnedIdentity(ctx, path)
	if e != nil {
		f.Close()
		return e
	}
	known[receiptAuthorityName] = identity
	if _, e = f.Write(authority); e == nil {
		e = f.Sync()
	}
	e = errors.Join(e, f.Close())
	if e != nil {
		return e
	}
	slots := &nativeReceiptSlots{root: stage, authority: a}
	publish := func() error {
		from, _ := windows.UTF16PtrFromString(stage)
		to, _ := windows.UTF16PtrFromString(n.Root)
		return windows.MoveFileEx(from, to, windows.MOVEFILE_WRITE_THROUGH)
	}
	// The outer deferred cleanup covers both creation and publication failures.
	return publishReceiptBootstrap(ctx, slots, r, publish, func() error { return nil })
}
func discardCreatedReceiptStage(ctx context.Context, stage string, known map[string]string) error {
	if _, e := os.Lstat(stage); os.IsNotExist(e) {
		return nil
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: stage, Private: true}})
	if e != nil {
		return e
	}
	defer pins.Close()
	for _, entry := range pins.Entries() {
		if entry.Directory {
			if entry.Path != stage {
				return errors.New("unexpected bootstrap directory retained")
			}
			continue
		}
		if known[filepath.Base(entry.Path)] != identityEntry(entry) {
			return errors.New("unrecorded bootstrap artifact retained")
		}
	}
	for _, entry := range pins.Entries() {
		if e = pins.Delete(ctx, entry.Path); e != nil {
			return e
		}
	}
	return nil
}
func (n *Native) recoverReceiptBootstrap(ctx context.Context) error {
	matches, e := filepath.Glob(n.Root + ".bootstrap-*")
	if e != nil {
		return e
	}
	if len(matches) > 16 {
		return errors.New("too many client bootstrap attempts; review retained staging")
	}
	var valid string
	for _, stage := range matches {
		slots, e := openNativeReceiptSlots(ctx, stage, n.Root)
		if e != nil {
			continue
		}
		if stage != n.Root+".bootstrap-"+slots.authority.ID {
			continue
		}
		r, _, _, e := loadReceiptSlots(ctx, slots)
		if e != nil || r.InstallRoot != n.App {
			continue
		}
		entries, e := os.ReadDir(stage)
		if e != nil || len(entries) != 3 {
			continue
		}
		if valid != "" {
			return errors.New("multiple authenticated bootstrap attempts require review")
		}
		valid = stage
	}
	if valid == "" {
		return nil
	}
	from, _ := windows.UTF16PtrFromString(valid)
	to, _ := windows.UTF16PtrFromString(n.Root)
	return windows.MoveFileEx(from, to, windows.MOVEFILE_WRITE_THROUGH)
}
