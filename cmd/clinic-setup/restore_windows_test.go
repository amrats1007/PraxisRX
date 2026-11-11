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
