//go:build windows

package main

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestClientDialogNativeLayoutAndDetails(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 144, 192} {
		for _, lang := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				func() {
					p, err := newClientPresentation(dpi)
					if err != nil {
						t.Fatal(err)
					}
					defer p.close()
					if err = p.setPresentation(lang, dark); err != nil {
						t.Fatal(err)
					}
					r := clientDialogRequest{Title: "Review clinic identity", Body: strings.Repeat("Review the clinic host before continuing. ", 20), Details: strings.Repeat("SHA256: 0123456789abcdef0123456789abcdef\r\n", 60), Action: "Continue", Cancel: "Cancel", Kind: "confirm"}
					if lang == "ar" {
						r.Title = "مراجعة هوية العيادة"
						r.Body = strings.Repeat("قارن بصمة الشهادة بمعلومات جهاز العيادة قبل المتابعة. ", 20)
						r.Action = "متابعة"
						r.Cancel = "إلغاء"
					}
					d, err := newClientDialog(0, p, r)
					if err != nil {
						t.Fatal(err)
					}
					defer d.close()
					var bounds clientRect
					user.NewProc("GetWindowRect").Call(d.window, uintptr(unsafe.Pointer(&bounds)))
					work := clientDialogWorkArea(0)
					if bounds.Left < work.Left || bounds.Right > work.Right || bounds.Top < work.Top || bounds.Bottom > work.Bottom {
						t.Fatalf("dialog leaves work area: %+v vs %+v", bounds, work)
					}
					for _, h := range []uintptr{d.body, d.details, d.action, d.cancel} {
						if h == 0 {
							t.Fatal("missing native content/action")
						}
						var rect clientRect
						user.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&rect)))
						if rect.Left < bounds.Left || rect.Right > bounds.Right || rect.Top < bounds.Top || rect.Bottom > bounds.Bottom || rect.Bottom <= rect.Top {
							t.Fatalf("clipped native control: %+v inside %+v", rect, bounds)
						}
					}
					if got := clientDialogTestText(d.details); got != r.Details {
						t.Fatal("technical diagnostic was truncated")
					}
					if d.detailsPanel.Top <= int32(d.headerBottom) || d.detailsPanel.Bottom > int32(d.footerTop) || d.heading.Bottom > int32(d.headerBottom) {
						t.Fatalf("dialog sections overlap: title %+v, panel %+v, header %d, footer %d", d.heading, d.detailsPanel, d.headerBottom, d.footerTop)
					}
					for _, action := range []uintptr{d.action, d.cancel} {
						var rect clientRect
						user.NewProc("GetWindowRect").Call(action, uintptr(unsafe.Pointer(&rect)))
						user.NewProc("MapWindowPoints").Call(0, d.window, uintptr(unsafe.Pointer(&rect)), 2)
						if rect.Top < int32(d.footerTop) {
							t.Fatal("dialog action leaves its fixed footer")
						}
					}
					font, _, _ := send.Call(d.details, 0x31, 0, 0)
					if font != p.latinSmall {
						t.Fatal("technical details lost Latin font")
					}
					style, _, _ := user.NewProc("GetWindowLongW").Call(d.details, uintptr(^uint32(15)))
					if style&0x200000 != 0 {
						t.Fatal("always visible native vertical scroll arrows")
					}
					send.Call(d.details, 0xB1, 0, 8)
					var start, end uint32
					send.Call(d.details, 0xB0, uintptr(unsafe.Pointer(&start)), uintptr(unsafe.Pointer(&end)))
					if start != 0 || end != 8 {
						t.Fatal("diagnostic is not selectable")
					}
					send.Call(d.details, 0xB6, 0, 8)
					if first, _, _ := send.Call(d.details, 0xCE, 0, 0); first == 0 {
						t.Fatal("long diagnostic cannot scroll")
					}
					if dir := os.Getenv("PRAXISRX_DESIGN_CAPTURE_DIR"); dir != "" && dpi == 96 {
						user.NewProc("ShowWindow").Call(d.window, 4)
						captureClientTestForm(t, d.window, p, filepath.Join(dir, fmt.Sprintf("client-dialog-%s-%t.png", lang, dark)))
					}
				}()
			}
		}
	}
}

func clientDialogTestText(h uintptr) string {
	n, _, _ := user.NewProc("GetWindowTextLengthW").Call(h)
	text := make([]uint16, n+1)
	getText.Call(h, uintptr(unsafe.Pointer(&text[0])), uintptr(len(text)))
	return windows.UTF16ToString(text)
}

func TestClientDialogKeyboardModalAndCleanup(t *testing.T) {
	for _, tc := range []struct {
		name   string
		key    uintptr
		target string
		want   bool
	}{{"escape", 27, "action", false}, {"cancel-enter", 13, "cancel", false}, {"action-enter", 13, "action", true}, {"close", 0, "", false}, {"external-destroy", 0, "", false}} {
		t.Run(tc.name, func(t *testing.T) {
			// The owner and its modal must share the same pumping UI thread.
			// t.Run starts a different goroutine from its parent test.
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			owner, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, 0, 0, 500, 400, 0, 0, 0, 0)
			if owner == 0 {
				t.Fatal("synthetic owner")
			}
			defer user.NewProc("DestroyWindow").Call(owner)
			d, err := newClientDialog(owner, nil, clientDialogRequest{Title: "مراجعة", Body: "معلومات العيادة", Action: "متابعة", Cancel: "إلغاء", Kind: "confirm"})
			if err != nil {
				t.Fatal(err)
			}
			defer d.close()
			d.beginModal()
			if focus, _, _ := user.NewProc("GetFocus").Call(); focus != d.cancel {
				t.Fatal("confirmation did not initially focus cancellation")
			}
			font := d.p.body
			if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(owner); enabled != 0 {
				t.Fatal("modal owner remained enabled")
			}
			if tc.name == "external-destroy" {
				user.NewProc("DestroyWindow").Call(d.window)
			} else if tc.key == 0 {
				send.Call(d.window, 0x10, 0, 0)
			} else {
				h := d.action
				if tc.target == "cancel" {
					h = d.cancel
				}
				m := clientDialogMessage{Window: h, Message: 0x100, WParam: tc.key}
				if !d.handleInput(&m) {
					t.Fatal("keyboard input not handled")
				}
			}
			if d.accepted != tc.want {
				t.Fatalf("choice %t, want %t", d.accepted, tc.want)
			}
			d.close()
			var fontData [128]byte
			if n, _, _ := clientGDI.NewProc("GetObjectW").Call(font, uintptr(len(fontData)), uintptr(unsafe.Pointer(&fontData[0]))); n != 0 {
				t.Fatal("standalone presentation font leaked")
			}
			if alive, _, _ := user.NewProc("IsWindow").Call(d.window); alive != 0 {
				t.Fatal("modal native window leaked")
			}
			if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(owner); enabled == 0 {
				t.Fatal("modal owner not restored")
			}
			clientDialogsMu.Lock()
			count := len(clientDialogs)
			clientDialogsMu.Unlock()
			if count != 0 {
				t.Fatal("stale dialog retained")
			}
		})
	}
}

func TestClientDialogModalLoopRepostsQuit(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	user.NewProc("PostQuitMessage").Call(73)
	accepted, err := showClientDialog(0, nil, clientDialogRequest{Title: "Synthetic quit", Body: "Synthetic content only.", Action: "Close", Kind: "info"})
	var message clientDialogMessage
	// Consume the reposted quit on this test thread so it cannot affect another test.
	found, _, _ := user.NewProc("PeekMessageW").Call(uintptr(unsafe.Pointer(&message)), 0, 0x12, 0x12, 1)
	if err != nil {
		t.Fatal(err)
	}
	if accepted {
		t.Fatal("quit accepted the primary action")
	}
	if found == 0 || message.Message != 0x12 || message.WParam != 73 {
		t.Fatalf("outer quit lost: found %d, message %+v", found, message)
	}
}

func TestClientDialogModalLoopRestoresOwnerFocus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	negative := -32000
	owner, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x90000000, uintptr(negative), uintptr(negative), 500, 400, 0, 0, 0, 0)
	if owner == 0 {
		t.Fatal("synthetic modal owner")
	}
	defer user.NewProc("DestroyWindow").Call(owner)
	edit, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wide("EDIT"))), 0, 0x50010000, 10, 10, 200, 30, owner, 1, 0, 0)
	if edit == 0 {
		t.Fatal("synthetic focused edit")
	}
	user.NewProc("SetFocus").Call(edit)
	if focus, _, _ := user.NewProc("GetFocus").Call(); focus != edit {
		t.Fatal("could not focus synthetic owner")
	}
	title := "Synthetic client modal loop"
	attempts := 0
	callback := windows.NewCallback(func(hwnd uintptr, msg uint32, id, tick uintptr) uintptr {
		attempts++
		dialog, _, _ := user.NewProc("FindWindowW").Call(uintptr(unsafe.Pointer(wide("PraxisRXClinicClientThemedDialog"))), uintptr(unsafe.Pointer(wide(title))))
		if dialog != 0 {
			user.NewProc("KillTimer").Call(owner, id)
			button, _, _ := user.NewProc("GetDlgItem").Call(dialog, 1)
			user.NewProc("PostMessageW").Call(button, 0x100, 13, 0)
		} else if attempts >= 100 {
			user.NewProc("KillTimer").Call(owner, id)
			user.NewProc("PostQuitMessage").Call(99)
		}
		return 0
	})
	timer, _, _ := user.NewProc("SetTimer").Call(owner, 78, 20, callback)
	if timer == 0 {
		t.Fatal("start bounded synthetic action timer")
	}
	defer user.NewProc("KillTimer").Call(owner, timer)
	accepted, err := showClientDialog(owner, nil, clientDialogRequest{Title: title, Body: "Synthetic content only.", Action: "Continue", Cancel: "Cancel", Kind: "confirm"})
	if err != nil {
		t.Fatal(err)
	}
	if !accepted {
		t.Fatal("native Enter action did not accept dialog")
	}
	if focus, _, _ := user.NewProc("GetFocus").Call(); focus != edit {
		t.Fatal("owner focus was not restored")
	}
}

// Generate visual evidence only when explicitly given an output directory.
// These are real native presentation windows backed by synthetic display data.
func TestClientDialogLocalizedCopyCaptures(t *testing.T) {
	dir := os.Getenv("PRAXISRX_DESIGN_CAPTURE_DIR")
	if dir == "" {
		t.Skip("set PRAXISRX_DESIGN_CAPTURE_DIR to capture synthetic dialogs")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 192} {
		for _, lang := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				if dpi == 192 && (lang != "ar" || !dark) {
					continue
				}
				func() {
					p, err := newClientPresentation(dpi)
					if err != nil {
						t.Fatal(err)
					}
					defer p.close()
					if err := p.setPresentation(lang, dark); err != nil {
						t.Fatal(err)
					}
					for _, key := range []string{"trustConfirm", "staticConfirm", "removeConfirm", "adoptConfirm", "failed", "complete", "removeComplete", "cleanupNotice", "missingPackage"} {
						func() {
							request := clientDialogRequest{Title: clientText(lang, "infoHeading"), Body: clientText(lang, key), Action: clientText(lang, "ok"), Kind: "info"}
							switch key {
							case "trustConfirm", "staticConfirm", "removeConfirm", "adoptConfirm":
								request.Title = clientText(lang, clientConfirmationHeading(key))
								request.Action = clientText(lang, "confirm")
								request.Cancel = clientText(lang, "cancel")
								request.Kind = "confirm"
							case "failed", "missingPackage":
								request.Title = clientText(lang, "errorHeading")
								request.Kind = "error"
							case "complete", "removeComplete":
								request.Title = clientText(lang, "successHeading")
								request.Kind = "success"
							}
							switch key {
							case "trustConfirm":
								request.Details = "https://PraxisRX:8443\r\nSHA-256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
							case "staticConfirm":
								request.Details = "IPv4: 192.168.20.31/24\r\nGateway: 192.168.20.1\r\nDNS: 192.168.20.1"
							case "removeConfirm", "adoptConfirm":
								request.Details = "https://PraxisRX:8443\r\nClinic root certificate\r\nPraxisRX browser shortcut"
								if lang == "ar" {
									request.Details = "https://PraxisRX:8443\r\nشهادة جذر العيادة\r\nاختصار المتصفح للعيادة"
								}
								request.Destructive = key == "removeConfirm"
							case "failed":
								request.Details = "GET https://PraxisRX:8443/api/health\r\ndial tcp 192.168.20.10:8443: connection timed out"
							case "cleanupNotice":
								request.Details = `C:\ProgramData\PraxisRX\Client\Removal\PraxisRX-Client-Setup.exe`
							case "missingPackage":
								request.Details = `open C:\ClinicClient\manifest.json: The system cannot find the file specified.`
							}
							d, err := newClientDialog(0, p, request)
							if err != nil {
								t.Fatalf("%s/%s/%t/%d: %v", key, lang, dark, dpi, err)
							}
							defer d.close()
							negative := -32000
							user.NewProc("SetWindowPos").Call(d.window, 0, uintptr(negative), uintptr(negative), 0, 0, 0x15)
							user.NewProc("ShowWindow").Call(d.window, 4)
							theme := "light"
							if dark {
								theme = "dark"
							}
							name := fmt.Sprintf("client-dialog-copy-%s-%s-%s-%d.png", key, lang, theme, dpi)
							captureClientTestForm(t, d.window, p, filepath.Join(dir, name))
						}()
					}
				}()
			}
		}
	}
}
