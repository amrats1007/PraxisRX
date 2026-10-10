//go:build windows

package main

import (
	"errors"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

func TestCompletionCertificateDetailsStayBehindNativeActionInBothModes(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, lan := range []bool{false, true} {
			name := lang + "/local"
			if lan {
				name = lang + "/lan"
			}
			t.Run(name, func(t *testing.T) {
				runtime.LockOSThread()
				t.Cleanup(runtime.UnlockOSThread)
				w := errorDialogTestOwner(t, lang, false)
				w.plan = previewSyntheticPlan(lan)
				state := "complete-local"
				if lan {
					state = "complete"
				}
				applyPreviewState(w, state)
				d, err := w.completionDialog(true)
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				mainText := windowText(d.detail)
				if strings.Contains(mainText, w.fingerprint) || strings.Contains(mainText, w.result.RootCertificateFile) {
					t.Fatal("main completion still shows certificate details")
				}
				getControl := user32.NewProc("GetDlgItem")
				button, _, _ := getControl.Call(d.window, 2107)
				if button == 0 || windowText(button) != uiText(lang, "technicalDetails") {
					t.Fatal("completion has no localized technical-details action")
				}
				d.beginModal()
				for _, keyboard := range []bool{false, true} {
					procSetFocus.Call(button)
					captured := captureAndDismissTechnicalPopup(d.window)
					if keyboard {
						if !d.handleInput(&message{Window: button, Message: 0x0100, WParam: 13}) {
							t.Fatal("Enter did not activate the focused technical-details action")
						}
					} else {
						procSendMessage.Call(button, 0x00f5, 0, 0) // native BM_CLICK
					}
					popup := <-captured
					if popup.err != nil {
						t.Fatal(popup.err)
					}
					if popup.title != uiText(lang, "technicalDetails") || !strings.Contains(popup.body, w.fingerprint) || !strings.Contains(popup.body, w.result.RootCertificateFile) {
						t.Fatal("technical popup lost its title, certificate or fingerprint")
					}
					for _, secret := range []string{snapshotDummyPhrase, snapshotDummyToken} {
						if strings.Contains(popup.body, secret) {
							t.Fatal("technical popup exposed a private value")
						}
					}
					if d.closed || !windowEnabled(d.window) || !w.complete || windowText(d.detail) != mainText {
						t.Fatal("closing technical details changed or closed completed setup")
					}
					if focus, _, _ := procGetFocus.Call(); focus != button {
						t.Fatal("technical dismissal did not restore the action's focus")
					}
				}
			})
		}
	}
}

func TestTechnicalFooterKeepsButtonsSeparateAtMinimumDialogWidth(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, width := range []int{360, 374, 386, 560} {
			x, size := technicalButtonLayout(width, lang)
			dismissX := 28
			if lang == "ar" {
				dismissX = width - 146
			}
			if x < 28 || x+size > width-28 || size < 118 || (lang == "ar" && x+size+12 > dismissX) || (lang == "en" && dismissX+118+12 > x) {
				t.Errorf("%s at width %d: technical button %d..%d crowds dismiss button %d..%d", lang, width, x, x+size, dismissX, dismissX+118)
			}
		}
	}
}

func TestTechnicalDialogShowsFingerprintWithoutInitialScrolling(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, lan := range []bool{false, true} {
			t.Run(lang+map[bool]string{false: "/local", true: "/lan"}[lan], func(t *testing.T) {
				runtime.LockOSThread()
				t.Cleanup(runtime.UnlockOSThread)
				w := errorDialogTestOwner(t, lang, false)
				w.plan = previewSyntheticPlan(lan)
				state := "complete-local"
				if lan {
					state = "complete"
				}
				applyPreviewState(w, state)
				main, err := w.completionDialog(true)
				if err != nil {
					t.Fatal(err)
				}
				defer main.Close()
				d, err := main.technicalDialog(true)
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				text := windowText(d.detail)
				if !strings.HasSuffix(text, w.fingerprint) {
					t.Fatal("technical details omit the fingerprint")
				}
				encoded, err := windows.UTF16FromString(text)
				if err != nil {
					t.Fatal(err)
				}
				lastLine, _, _ := procSendMessage.Call(d.detail, 0x00c9, uintptr(len(encoded)-2), 0) // EM_LINEFROMCHAR
				first, _, _ := procSendMessage.Call(d.detail, statusEMGetFirstVisibleLine, 0, 0)
				if lastLine >= first+uintptr(statusEditPage(d.detail)) {
					t.Fatalf("fingerprint ends on line %d, outside initial page %d..%d", lastLine, first, first+uintptr(statusEditPage(d.detail))-1)
				}
			})
		}
	}
}

func TestCompletionFallbackKeepsCertificateDetailsAvailableOnDemand(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, lan := range []bool{false, true} {
			for _, answer := range []int32{7, 6} {
				w := &wizard{lang: lang, plan: setup.Plan{LAN: lan}, fingerprint: strings.Repeat("b", 64), result: setup.Result{
					Origin: "https://PraxisRX:8443", RecoveryFile: `C:\preview\recovery.pkg`, RootCertificateFile: `C:\preview\root.crt`, RecoveryPassphrase: "PRIVATE PHRASE", BootstrapToken: "PRIVATE TOKEN",
				}}
				var texts, titles []string
				var styles []uint32
				w.showCompletionFallback(func(_ uintptr, text, title string, flags uint32) int32 {
					texts, titles, styles = append(texts, text), append(titles, title), append(styles, flags)
					return answer
				})
				want := 1
				if answer == 6 {
					want = 2
				}
				if len(texts) != want || styles[0]&0xf != windows.MB_YESNO {
					t.Errorf("%s LAN=%v answer=%d: optional technical fallback has %d messages, want %d", lang, lan, answer, len(texts), want)
					continue
				}
				if strings.Contains(texts[0], w.fingerprint) || strings.Contains(texts[0], w.result.RootCertificateFile) {
					t.Error("fallback shows technical values before user chooses them")
				}
				if answer == 6 && (titles[1] != uiText(lang, "technicalDetails") || !strings.Contains(texts[1], w.fingerprint) || !strings.Contains(texts[1], w.result.RootCertificateFile)) {
					t.Error("fallback lost certificate data after accepting technical details")
				}
				for _, text := range texts {
					if strings.Contains(text, w.result.RecoveryPassphrase) || strings.Contains(text, w.result.BootstrapToken) {
						t.Error("fallback exposed private credentials")
					}
				}
			}
		}
	}
}

func TestCompletionFallbackWithoutCertificateHasOnlyDismissal(t *testing.T) {
	w := &wizard{lang: "en", result: setup.Result{Origin: "https://PraxisRX:8443"}}
	var calls int
	w.showCompletionFallback(func(_ uintptr, text, title string, flags uint32) int32 {
		calls++
		if flags&0xf != windows.MB_OK || strings.Contains(text, "Would you like") {
			t.Fatal("no-data fallback offers unavailable technical details")
		}
		return 6
	})
	if calls != 1 {
		t.Fatal("no-data fallback opened another message")
	}
}

type technicalPopupCapture struct {
	title, body string
	err         error
}

// Observe only our owned offscreen popup, using native HWND queries, and post
// Escape so the real nested modal loop exercises dismissal and focus restore.
func captureAndDismissTechnicalPopup(owner uintptr) <-chan technicalPopupCapture {
	result := make(chan technicalPopupCapture, 1)
	go func() {
		deadline := time.Now().Add(3 * time.Second)
		getControl := user32.NewProc("GetDlgItem")
		for time.Now().Before(deadline) {
			var child uintptr
			errorDialogMu.Lock()
			for hwnd, dialog := range errorDialogs {
				if dialog.owner == owner {
					child = hwnd
					break
				}
			}
			errorDialogMu.Unlock()
			if child != 0 {
				edit, _, _ := getControl.Call(child, errorDetailControl)
				if edit != 0 {
					if body := windowText(edit); body != "" {
						result <- technicalPopupCapture{title: windowText(child), body: body}
						procPostMessage.Call(child, 0x0100, 27, 0)
						return
					}
				}
			}
			time.Sleep(5 * time.Millisecond)
		}
		result <- technicalPopupCapture{err: errors.New("technical popup did not open")}
		procPostMessage.Call(owner, wmClose, 0, 0)
	}()
	return result
}
