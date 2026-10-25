//go:build windows

package main

import (
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestNetworkControlsAfterToggleCaptures(t *testing.T) {
	dir := os.Getenv("PRAXISRX_NETWORK_CAPTURE_DIR")
	if dir == "" {
		t.Skip("optional native network control captures")
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			func() {
				d, _ := networkComboTestDialog(t, language, dark, 120)
				defer d.Close()
				x := -32000
				snapshotSetWindowPos.Call(d.window, 0, uintptr(x), uintptr(x), 0, 0, 0x15)
				procShowWindow.Call(d.window, 4)
				checkbox, _, _ := user32.NewProc("GetDlgItem").Call(d.window, networkPrivateControl)
				for _, state := range []string{"before", "checked", "unchecked"} {
					if state != "before" {
						procSendMessage.Call(checkbox, 0xf5, 0, 0)
					}
					if checked(checkbox) != (state == "checked") {
						t.Fatal("native toggle did not preserve check state")
					}
					img, err := captureOffscreenWindow(d.window, d.theme)
					if err != nil {
						t.Fatal(err)
					}
					path := filepath.Join(dir, fmt.Sprintf("network-%s-dark%t-%s.png", language, dark, state))
					f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
					if err != nil {
						t.Fatal(err)
					}
					if err = png.Encode(f, img); err != nil {
						f.Close()
						t.Fatal(err)
					}
					if err = f.Close(); err != nil {
						t.Fatal(err)
					}
				}
			}()
		}
	}
}
