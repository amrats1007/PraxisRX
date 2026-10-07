//go:build windows

package main

import (
	"bytes"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/setup"
	"path/filepath"
	"runtime"
	"testing"
	"unicode/utf16"
	"unsafe"
)

func TestPlanCommandDoesNotNeedPayloadOrRunHostEffects(t *testing.T) {
	root := t.TempDir()
	loc := setup.Locations{ProgramFiles: filepath.Join(root, "program-files"), ProgramData: filepath.Join(root, "program-data")}
	var out bytes.Buffer
	if err := planCommand([]string{"--plan", "--lan", "--data-dir", filepath.Join(root, "records"), "--backup-dir", filepath.Join(root, "backups")}, loc, "CLINIC-PC", []string{"192.168.1.3"}, &out); err != nil {
		t.Fatal(err)
	}
	var p setup.Plan
	if err := json.Unmarshal(out.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	if !p.LAN || p.Runtime.RequireBitLocker || p.Runtime.LANOrigin != "https://PraxisRx:8443" {
		t.Fatalf("unexpected dry-run: %+v", p)
	}
}

func TestGeneratedRecoveryAndBootstrapDisplaysAreReadonlyMaskedAndUnicodeRetained(t *testing.T) {
	fields := wizardFields()
	for _, id := range []int{controlPassphrase, controlToken} {
		found := false
		for _, field := range fields {
			if field.ID == id {
				found = true
				if field.Style&editPassword == 0 || field.Style&0x0800 == 0 {
					t.Fatal("generated secret display permits typing or is visible")
				}
			}
		}
		if !found {
			t.Fatal("recovery field is missing")
		}
	}
	for _, field := range fields {
		if field.ID == 106 && field.Class == "EDIT" {
			t.Fatal("installer still asks the user to confirm a phrase")
		}
	}
	text := "عبارة استرداد طويلة 🔐"
	u := append(utf16.Encode([]rune(text)), 0)
	if decodeWindowText(u) != text {
		t.Fatal("UTF-16 Arabic input was changed")
	}
}

func TestNativeWindowStructuresMatchPointerWidth(t *testing.T) {
	wide := unsafe.Sizeof(uintptr(0)) == 8
	wantClass, wantMessage, wantBrowse := uintptr(48), uintptr(32), uintptr(32)
	if wide {
		wantClass, wantMessage, wantBrowse = 80, 48, 64
	}
	if unsafe.Sizeof(windowClass{}) != wantClass || unsafe.Sizeof(message{}) != wantMessage || unsafe.Sizeof(browseInfo{}) != wantBrowse {
		t.Fatal("Win32 structures assume the wrong pointer width")
	}
}

func TestWizardFitsSmallScreensAtHighDPI(t *testing.T) {
	dpi := windowScale(144, 1366, 768)
	if wizardHeight*dpi/96+40 > 720 || wizardWidth*dpi/96+16 > 1334 {
		t.Fatal("wizard completion buttons fall outside the screen")
	}
}

func TestNativeClipboardMemoryCopyRetainsArabicAndTerminator(t *testing.T) {
	text := "رمز إعداد خاص 🔐"
	encoded := append(utf16.Encode([]rune(text)), 0)
	storage, _, err := procGlobalAlloc.Call(2, uintptr(len(encoded)*2))
	if storage == 0 {
		t.Fatal(err)
	}
	defer procGlobalFree.Call(storage)
	pointer, _, err := procGlobalLock.Call(storage)
	if pointer == 0 {
		t.Fatal(err)
	}
	defer procGlobalUnlock.Call(storage)
	moveUTF16ToNative(pointer, encoded)
	actual := make([]uint16, len(encoded))
	procMoveMemory.Call(uintptr(unsafe.Pointer(&actual[0])), pointer, uintptr(len(actual)*2))
	runtime.KeepAlive(actual)
	if decodeWindowText(actual) != text || actual[len(actual)-1] != 0 {
		t.Fatal("native clipboard copy changed UTF-16 text or omitted its terminator")
	}
}
