//go:build windows

package main

import (
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestRestoreActionOnlyAvailableOnFreshIdleHost(t *testing.T) {
	for _, state := range []struct {
		w    wizard
		want bool
	}{{wizard{}, true}, {wizard{existing: true}, false}, {wizard{busy: true}, false}, {wizard{complete: true}, false}, {wizard{hostCompleted: true}, false}} {
		if state.w.canRestoreClinic() != state.want {
			t.Fatal("restore availability permits existing or active clinic")
		}
	}
}

func TestRestoreRetryBeforeJournalCannotBecomeFreshInstallation(t *testing.T) {
	w := wizard{}
	original := setup.RestoreRequest{Archive: `C:\backup.zip`, Passphrase: "wrong original phrase"}
	if _, accepted, err := w.restoreInputForAttempt(&original, nil); err != nil || !accepted {
		t.Fatal("initial restore request rejected", err)
	}
	selected := 0
	next, accepted, err := w.restoreInputForAttempt(nil, func(*wizard) (setup.RestoreRequest, bool, error) {
		selected++
		return setup.RestoreRequest{Archive: original.Archive, Passphrase: "correct original phrase"}, true, nil
	})
	if err != nil || !accepted || selected != 1 || next == nil || next.Passphrase != "correct original phrase" {
		t.Fatal("retry silently became a new installation", err)
	}
	next, accepted, err = w.restoreInputForAttempt(nil, func(*wizard) (setup.RestoreRequest, bool, error) { return setup.RestoreRequest{}, false, nil })
	if err != nil || accepted || next != nil {
		t.Fatal("cancelled retry can proceed as a fresh installation")
	}
}

func TestRestoreDialogMasksPhraseValidatesAndCancelsWithoutResult(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			t.Run(language+map[bool]string{true: "-dark", false: "-light"}[dark], func(t *testing.T) {
				runtime.LockOSThread()
				t.Cleanup(runtime.UnlockOSThread)
				w := errorDialogTestOwner(t, language, dark)
				d, form, err := newRestoreDialog(w, true)
				if err != nil {
					t.Fatal(err)
				}
				if d.applyValidatedAction() || d.closed {
					t.Fatal("empty form accepted")
				}
				setText(form.controls[restorePhraseControl], "private original phrase")
				char, _, _ := procSendMessage.Call(form.controls[restorePhraseControl], 0xD2, 0, 0)
				if char == 0 {
					t.Fatal("phrase is visible")
				}
				form.togglePhrase()
				char, _, _ = procSendMessage.Call(form.controls[restorePhraseControl], 0xD2, 0, 0)
				if char != 0 {
					t.Fatal("show phrase did not work")
				}
				form.togglePhrase()
				setText(form.controls[restoreArchiveControl], `C:\Offline\clinic-backup.zip`)
				captureRestoreForm(t, d, language+map[bool]string{true: "-dark", false: "-light"}[dark])
				d.Close()
				if form.result.Passphrase != "" || form.result.Archive != "" {
					t.Fatal("cancel retained a restore request")
				}
			})
		}
	}
}

func captureRestoreForm(t *testing.T, d *setupErrorDialog, name string) {
	t.Helper()
	directory := os.Getenv("PRAXISRX_RESTORE_CAPTURE_DIR")
	if directory == "" {
		return
	}
	if err := os.MkdirAll(directory, 0700); err != nil {
		t.Fatal(err)
	}
	offscreen := -32000
	snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), 0, 0, 0x15)
	procShowWindow.Call(d.window, 4)
	img, err := captureOffscreenWindow(d.window, d.theme)
	if err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(filepath.Join(directory, name+".png"))
	if err != nil {
		t.Fatal(err)
	}
	err = png.Encode(file, img)
	closeErr := file.Close()
	if err != nil {
		t.Fatal(err)
	}
	if closeErr != nil {
		t.Fatal(closeErr)
	}
}

func TestRestoreFilePickerStructureMatchesWindowsABI(t *testing.T) {
	want := uintptr(88)
	if unsafe.Sizeof(uintptr(0)) == 8 {
		want = 152
	}
	if unsafe.Sizeof(restoreOpenFileName{}) != want {
		t.Fatalf("OPENFILENAMEW ABI size=%d want %d", unsafe.Sizeof(restoreOpenFileName{}), want)
	}
}

func TestRestoreInputsLeaveSpaceForCompleteTopBorders(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			runtime.LockOSThread()
			t.Cleanup(runtime.UnlockOSThread)
			w := errorDialogTestOwner(t, language, false)
			d, f, err := newRestoreDialog(w, true)
			if err != nil {
				t.Fatal(err)
			}
			for _, pair := range [][2]int{{5110, restoreArchiveControl}, {5111, restorePhraseControl}} {
				var label, input themeRect
				snapshotGetWindowRect.Call(f.controls[pair[0]], uintptr(unsafe.Pointer(&label)))
				snapshotGetWindowRect.Call(f.controls[pair[1]], uintptr(unsafe.Pointer(&input)))
				if gap := (input.Top - label.Bottom) - d.theme.px(4); gap < d.theme.px(6) {
					t.Errorf("%s input %d label overlaps border: gap=%d", language, pair[1], gap)
				}
				button := restoreBrowseControl
				if pair[1] == restorePhraseControl {
					button = restoreShowControl
				}
				var frame themeRect
				snapshotGetWindowRect.Call(f.controls[button], uintptr(unsafe.Pointer(&frame)))
				setText(f.controls[pair[1]], "sample value")
				position, _, _ := procSendMessage.Call(f.controls[pair[1]], 0x00d6, 0, 0) // EM_POSFROMCHAR
				top := input.Top + int32(int16(position>>16))
				delta := top*2 + statusEditLineHeight(f.controls[pair[1]]) - frame.Top - frame.Bottom
				if delta < -2 || delta > 2 {
					t.Errorf("%s input %d text is not vertically centered: doubled delta=%d", language, pair[1], delta)
				}
			}
			d.Close()
		})
	}
}

func TestRestoreBrowseFlushesPendingControlsBeforeAndAfterPicker(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			runtime.LockOSThread()
			t.Cleanup(runtime.UnlockOSThread)
			w := errorDialogTestOwner(t, language, false)
			d, f, err := newRestoreDialog(w, true)
			if err != nil {
				t.Fatal(err)
			}
			offscreen := -32000
			snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), 0, 0, 0x15)
			procShowWindow.Call(d.window, 4)
			procRedrawWindow.Call(d.window, 0, 0, 0x185)
			buttons := []uintptr{d.closeButton, d.dismiss, d.actionButton, f.controls[restoreBrowseControl], f.controls[restoreShowControl]}
			check := func(phase string) {
				for _, h := range buttons {
					if pending, _, _ := user32.NewProc("GetUpdateRect").Call(h, 0, 0); pending != 0 {
						t.Errorf("%s/%s button has deferred paint", language, phase)
					}
				}
			}
			f.chooseArchive = func(uintptr, string) (string, error) {
				check("before picker")
				procRedrawWindow.Call(d.window, 0, 0, 0x85)
				return "", nil
			}
			procRedrawWindow.Call(d.window, 0, 0, 0x85)
			if !d.onCommand(restoreBrowseControl) {
				t.Fatal("browse command not handled")
			}
			check("after picker")
			d.Close()
		})
	}
}

func TestRestoreDialogAcceptsOriginalPhrasePrivately(t *testing.T) {
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	w := errorDialogTestOwner(t, "ar", false)
	d, form, err := newRestoreDialog(w, true)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	setText(form.controls[restoreArchiveControl], `C:\Offline\backup.zip`)
	setText(form.controls[restorePhraseControl], "عبارة الاسترداد الأصلية الخاصة بالعيادة")
	if !windowEnabled(d.actionButton) || !d.applyValidatedAction() || form.result.Archive != `C:\Offline\backup.zip` || form.result.Passphrase != "عبارة الاسترداد الأصلية الخاصة بالعيادة" {
		t.Fatal("valid restore form did not deliver private input")
	}
}

func TestRestoredCompletionUsesExistingAccountsAndOriginalPhrase(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		result := setup.Result{Restored: true, Origin: "https://PraxisRX:8443", RecoveryFile: "clinic-recovery.pkg"}
		text := localizedCompletionText(language, result, false, "")
		if !strings.Contains(text, uiText(language, "restoreLogin")) || !strings.Contains(text, uiText(language, "restoreKeepPhrase")) {
			t.Fatal("completion is missing restoration handoff", text)
		}
		if strings.Contains(text, "enter its actual details") || strings.Contains(text, "أدخل بياناتها الفعلية") || strings.Contains(text, "manually") {
			t.Fatal("restored clinic is being treated as a fresh setup", text)
		}
	}
}
