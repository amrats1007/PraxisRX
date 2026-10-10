//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestCompletionDialogHasLocalizedAccessibleSuccessLabels(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			t.Run(language+map[bool]string{false: "/light", true: "/dark"}[dark], func(t *testing.T) {
				runtime.LockOSThread()
				t.Cleanup(runtime.UnlockOSThread)
				w := errorDialogTestOwner(t, language, dark)
				d, err := newSetupCompletionDialog(w, w.window, "https://PraxisRX:8443", true)
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				if d.theme != w.theme || d.ownTheme {
					t.Fatal("completion dialog did not reuse the installer's presentation")
				}
				if title := windowText(d.window); title != uiText(language, "completionTitle") || title == "completionTitle" {
					t.Fatal("completion window title is not localized")
				}
				getControl := user32.NewProc("GetDlgItem")
				for _, label := range []struct {
					id              int
					completion, old string
				}{{errorHeadingControl, "completionHeading", "errorHeading"}, {errorLabelControl, "completionDetails", "errorDetails"}, {errorDismissControl, "completionDismiss", ""}} {
					hwnd, _, _ := getControl.Call(d.window, uintptr(label.id))
					caption := windowText(hwnd)
					if hwnd == 0 || caption != uiText(language, label.completion) || caption == label.completion || caption == "" {
						t.Fatalf("completion %s is not a localized native control", label.completion)
					}
					if label.old != "" && caption == uiText(language, label.old) {
						t.Fatalf("completion %s still uses failure wording", label.completion)
					}
				}
			})
		}
	}
}

func TestCompletionDialogKeepsAllHandoffInformationSelectableAndScrollable(t *testing.T) {
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	w := errorDialogTestOwner(t, "ar", true)
	detail := "https://PraxisRX:8443\r\n" + strings.Repeat("معلومات الوصول وملف حزمة الاسترداد C:\\PraxisRX-Preview\\backups\\recovery.json\r\n", 90) + "END OF HANDOFF"
	d, err := newSetupCompletionDialog(w, w.window, detail, true)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if got := windowText(d.detail); got != detail {
		t.Fatal("completion popup truncated the handoff information")
	}
	styleIndex := int32(-16)
	style, _, _ := procGetWindowLong.Call(d.detail, uintptr(styleIndex))
	if style&0x0800 == 0 || style&0x0004 == 0 {
		t.Fatal("completion information lost its readonly multiline native edit")
	}
	if count, _, _ := procSendMessage.Call(d.detail, statusEMGetLineCount, 0, 0); count <= uintptr(statusEditPage(d.detail)) {
		t.Fatal("long completion information lacks a scrollable native page")
	}
	if style, _, _ := procGetWindowLong.Call(d.scroll, uintptr(styleIndex)); style&windowsVisible == 0 {
		t.Fatal("long completion information omitted its conditional vertical scrollbar")
	}
	if !HandleStatusScroll(d.detail, d.scroll, 3) {
		t.Fatal("completion scrollbar did not handle Page Down")
	}
	if first, _, _ := procSendMessage.Call(d.detail, statusEMGetFirstVisibleLine, 0, 0); first == 0 {
		t.Fatal("completion scrollbar did not scroll the information")
	}
	procSendMessage.Call(d.detail, 0x00b1, 5, 23)
	var start, end uint32
	procSendMessage.Call(d.detail, 0x00b0, uintptr(unsafe.Pointer(&start)), uintptr(unsafe.Pointer(&end)))
	if start != 5 || end != 23 {
		t.Fatal("completion information no longer supports native text selection")
	}
}

func TestCompletionDialogModalDismissalReturnsToCompletedInstaller(t *testing.T) {
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	w := errorDialogTestOwner(t, "en", false)
	w.complete = true
	procSetFocus.Call(w.controls[controlInstall])
	d, err := newSetupCompletionDialog(w, w.window, "Completed setup information", true)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	procPostMessage.Call(d.dismiss, 0x0100, 27, 0)
	if err := d.runModal(); err != nil {
		t.Fatal(err)
	}
	if !d.closed || !windowEnabled(w.window) || !w.complete {
		t.Fatal("dismissal did not return to the completed installer")
	}
	if focus, _, _ := procGetFocus.Call(); focus != w.controls[controlInstall] {
		t.Fatal("completion dismissal did not restore its owner's focus")
	}
	if alive, _, _ := errorIsWindow.Call(w.window); alive == 0 {
		t.Fatal("completion dismissal closed the installer")
	}
	var quit message
	if pending, _, _ := user32.NewProc("PeekMessageW").Call(uintptr(unsafe.Pointer(&quit)), 0, 0x0012, 0x0012, 1); pending != 0 {
		t.Fatal("completion dismissal manufactured an application quit")
	}
}
