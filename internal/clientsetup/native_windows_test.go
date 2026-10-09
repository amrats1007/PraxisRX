//go:build windows

package clientsetup

import (
	"context"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"testing"
)

func TestSyntheticProtectedReceiptAndStagedCopy(t *testing.T) {
	if !windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("synthetic protected ACL fixture requires elevated token")
	}
	base := t.TempDir()
	n := &Native{Root: filepath.Join(base, "ClientReceipt"), App: filepath.Join(base, "ClientApp")}
	m, root := fixture(t, true)
	r := &Receipt{Version: 1, Manifest: m, Root: root, Effects: BuildEffects(m, root, []byte("synthetic executable bytes only"))}
	tool := &r.Effects[6]
	tool.Owned = true
	tool.State = "done"
	ctx := context.Background()
	if e := n.Create(ctx, *tool); e != nil {
		t.Fatal(e)
	}
	id, e := n.Identity(ctx, *tool)
	if e != nil {
		t.Fatal(e)
	}
	tool.Identity = id
	if e = n.Save(ctx, r); e != nil {
		t.Fatal(e)
	}
	saved, e := n.Load(ctx)
	if e != nil || saved.Effects[6].Identity != id {
		t.Fatalf("receipt %v", e)
	}
	source := filepath.Join(n.App, "PraxisRX-Client-Setup.exe")
	stage, e := n.StageRemoval(ctx, source)
	if e != nil {
		t.Fatal(e)
	}
	if e = n.VerifyStagedTool(ctx, stage); e != nil {
		t.Fatal(e)
	}
	if e = os.WriteFile(stage, []byte("changed"), 0600); e != nil {
		t.Fatal(e)
	}
	if e = n.VerifyStagedTool(ctx, stage); e == nil {
		t.Fatal("changed staged helper accepted")
	}
	if e = n.Delete(ctx, *tool); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(source); !os.IsNotExist(e) {
		t.Fatal("exact synthetic file was not removed")
	}
}

func TestSyntheticReceiptSlotsRecoverInterruptedWriteAndBootstrap(t *testing.T) {
	if !windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("synthetic protected ACL fixture requires elevated token")
	}
	ctx := context.Background()
	base := t.TempDir()
	n := &Native{Root: filepath.Join(base, "Receipt"), App: filepath.Join(base, "App")}
	r := slotFixture(t)
	if e := n.Save(ctx, r); e != nil {
		t.Fatal(e)
	}
	slots, e := openNativeReceiptSlots(ctx, n.Root, n.Root)
	if e != nil {
		t.Fatal(e)
	}
	_, chosen, _, e := loadReceiptSlots(ctx, slots)
	if e != nil {
		t.Fatal(e)
	}
	if e = slots.WriteSlot(ctx, 1-chosen, []byte(`{"interrupted"`)); e != nil {
		t.Fatal(e)
	}
	if _, e = n.Load(ctx); e != nil {
		t.Fatal("interrupted inactive slot poisoned authority", e)
	}
	r.Removing = true
	if e = n.Save(ctx, r); e != nil {
		t.Fatal(e)
	}
	stage := n.Root + ".bootstrap-" + slots.authority.ID
	from, _ := windows.UTF16PtrFromString(n.Root)
	to, _ := windows.UTF16PtrFromString(stage)
	if e = windows.MoveFileEx(from, to, windows.MOVEFILE_WRITE_THROUGH); e != nil {
		t.Fatal(e)
	}
	loaded, e := n.Load(ctx)
	if e != nil || !loaded.Removing {
		t.Fatal("valid bootstrap was not recovered", e)
	}
	if _, e = os.Stat(stage); !os.IsNotExist(e) {
		t.Fatal("bootstrap namespace was not published")
	}
}
