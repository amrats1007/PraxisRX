//go:build windows

package main

import (
	"errors"
	"fmt"
	"runtime"
	"testing"
	"unsafe"
)

func startupRepairTestDialog(t *testing.T, language string, dark bool) *setupErrorDialog {
	t.Helper()
	d, err := newSetupDialog(nil, 0, uiText(language, "errorTitle"), "Synthetic repair details", true, setupDialogCopy{
		headingKey: "errorHeading", detailsKey: "errorDetails", dismissKey: "repairCancel", actionKey: "repairAction",
		language: language, dark: dark, allowLanguageSwitch: true, width: 360,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(d.Close)
	offscreen := int32(-32000)
	if ok, _, _ := snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), uintptr(d.theme.px(d.width)), uintptr(d.theme.px(d.height)), 0x0616); ok == 0 {
		t.Fatal("could not place synthetic dialog offscreen")
	}
	return d
}

func TestStartupRepairDialogDefaultsToCancelAndRequiresExplicitAction(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			for _, action := range []string{"default-enter", "escape", "cancel", "close", "repair-click", "repair-enter", "language-click", "language-enter"} {
				t.Run(language+"/"+action, func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					d := startupRepairTestDialog(t, language, dark)
					if d.theme.Language != language || d.theme.Dark != dark || d.width != 360 || d.actionButton == 0 || d.languageButton == 0 {
						t.Fatal("startup dialog lost selected presentation, narrow layout, repair or language action")
					}
					d.beginModal()
					if focus, _, _ := procGetFocus.Call(); focus != 0 && focus == d.actionButton {
						t.Fatal("repair action became the default keyboard choice")
					}
					want := setupDialogCancel
					switch action {
					case "default-enter":
						d.handleInput(&message{Window: d.dismiss, Message: 0x0100, WParam: 13})
					case "escape":
						d.handleInput(&message{Window: d.actionButton, Message: 0x0100, WParam: 27})
					case "cancel":
						procSendMessage.Call(d.window, wmCommand, errorDismissControl, d.dismiss)
					case "close":
						procSendMessage.Call(d.window, wmClose, 0, 0)
					case "repair-click":
						want = setupDialogAction
						procSendMessage.Call(d.window, wmCommand, errorActionControl, d.actionButton)
					case "repair-enter":
						want = setupDialogAction
						d.handleInput(&message{Window: d.actionButton, Message: 0x0100, WParam: 13})
					case "language-click":
						want = setupDialogLanguage
						procSendMessage.Call(d.window, wmCommand, errorLanguageControl, d.languageButton)
					case "language-enter":
						want = setupDialogLanguage
						d.handleInput(&message{Window: d.languageButton, Message: 0x0100, WParam: 13})
					}
					if !d.closed || d.choice != want {
						t.Fatalf("dialog did not bind its outcome to explicit %s: closed=%v choice=%d", action, d.closed, d.choice)
					}
					if d.theme.BodyFont != 0 || d.theme.backgroundBrush != 0 {
						t.Fatal("closed startup dialog retained its owned theme")
					}
				})
			}
		}
	}
}

func TestStartupRepairNarrowDialogKeepsFullActionLabelReadable(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			d := startupRepairTestDialog(t, language, false)
			want := "Repair installation permissions"
			if language == "ar" {
				want = "إصلاح صلاحيات التثبيت"
			}
			if d.actionButton == 0 || windowText(d.actionButton) != want {
				t.Fatal("narrow repair dialog lost its full accessible action")
			}
			var action, cancel themeRect
			for _, item := range []struct {
				window uintptr
				rect   *themeRect
			}{{d.actionButton, &action}, {d.dismiss, &cancel}} {
				if ok, _, _ := snapshotGetWindowRect.Call(item.window, uintptr(unsafe.Pointer(item.rect))); ok == 0 {
					t.Fatal("read native button dimensions")
				}
				snapshotMapWindowPoints.Call(0, d.window, uintptr(unsafe.Pointer(item.rect)), 2)
			}
			dc, _, _ := themeCreateCompatibleDC.Call(0)
			if dc == 0 {
				t.Fatal("create text measurement context")
			}
			defer themeDeleteDC.Call(dc)
			textWidth := d.theme.textWidth(dc, windowText(d.actionButton), d.theme.TextFont(), language == "ar")
			if action.Right-action.Left < textWidth+d.theme.px(16) || action.Left < 0 || action.Right > d.theme.px(d.width) || action.Bottom > d.theme.px(d.height) {
				t.Fatal("repair action caption is clipped in the minimum-width native dialog")
			}
			if action.Left < cancel.Right && cancel.Left < action.Right && action.Top < cancel.Bottom && cancel.Top < action.Bottom {
				t.Fatal("repair and cancel actions overlap")
			}
		})
	}
}

func TestStartupRepairBusyDialogRejectsDismissalUntilCompletion(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	d, err := newSetupDialog(nil, 0, uiText("en", "errorTitle"), "Synthetic repair in progress", true, setupDialogCopy{headingKey: "errorHeading", detailsKey: "errorDetails", dismissKey: "errorDismiss", language: "en", busy: true})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if d.dismiss != 0 || d.closeButton != 0 || d.actionButton != 0 || !d.busy {
		t.Fatal("active repair exposed a cancellation/close action")
	}
	d.transactionActive.Store(true)
	t.Cleanup(func() { d.transactionDone.Store(true); d.Close() })
	d.Close()
	if d.closed {
		t.Fatal("transaction closed before the worker result")
	}
	for _, key := range []uintptr{13, 27} {
		if !d.handleInput(&message{Window: d.detail, Message: 0x0100, WParam: key}) || d.closed {
			t.Fatal("busy repair accepted Enter/Escape dismissal")
		}
	}
	procSendMessage.Call(d.window, wmClose, 0, 0)
	if d.closed {
		t.Fatal("busy repair accepted window close")
	}
	procSendMessage.Call(d.window, wmRepairDialogFinished, 0, 0)
	if d.closed {
		t.Fatal("unverified completion message dismissed an active repair")
	}
	d.transactionDone.Store(true)
	procSendMessage.Call(d.window, wmRepairDialogFinished, 0, 0)
	if !d.closed {
		t.Fatal("completed repair did not release its busy dialog")
	}
}

func TestStartupRepairProgressPumpsUntilWorkerFinishes(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			t.Run(language+fmt.Sprint(dark), func(t *testing.T) {
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				d, err := newSetupDialog(nil, 0, uiText(language, "repairProgressHeading"), uiText(language, "repairProgressNotice"), true, setupDialogCopy{headingKey: "repairProgressHeading", detailsKey: "repairProgressDetails", language: language, dark: dark, busy: true})
				if err != nil {
					t.Fatal(err)
				}
				offscreen := int32(-32000)
				snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), uintptr(d.theme.px(d.width)), uintptr(d.theme.px(d.height)), 0x0616)
				if d.theme.Language != language || d.theme.Dark != dark || windowText(d.detail) != uiText(language, "repairProgressNotice") {
					t.Fatal("progress lost selected presentation or maintenance status")
				}
				result := make(chan error, 1)
				failure := errors.New("synthetic restart failed (5)")
				starts := 0
				window := d.window
				err = runStartupRepairProgress(d, func() <-chan error {
					starts++
					go func() {
						procPostMessage.Call(window, wmClose, 0, 0)
						procPostMessage.Call(window, wmRepairDialogFinished, 0, 0)
						result <- failure
					}()
					return result
				})
				if !errors.Is(err, failure) || starts != 1 || !d.closed || !d.transactionDone.Load() || d.theme.BodyFont != 0 {
					t.Fatal("progress did not wait for the worker result and release its dialog/theme")
				}
			})
		}
	}
}
