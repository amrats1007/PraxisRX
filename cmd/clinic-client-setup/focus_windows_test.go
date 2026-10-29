//go:build windows

package main

import (
	"fmt"
	"runtime"
	"testing"
	"unsafe"
)

func TestClientHeaderButtonsRespectFocusVisibility(t *testing.T) {
	for _, dpi := range []int{96, 144, 192} {
		for _, lang := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				t.Run(fmt.Sprintf("%d-%s-dark=%v", dpi, lang, dark), func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					p, err := newClientPresentation(dpi)
					if err != nil {
						t.Fatal(err)
					}
					defer p.close()
					if err := p.setPresentation(lang, dark); err != nil {
						t.Fatal(err)
					}
					x := -32000
					parent, _, err := createWindow.Call(0x08010000, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x82000000, uintptr(x), uintptr(x), uintptr(p.px(120)), uintptr(p.px(60)), 0, 0, 0, 0)
					if parent == 0 {
						t.Fatal(err)
					}
					defer user.NewProc("DestroyWindow").Call(parent)
					w := &wizard{presentation: p}
					for _, id := range []int{3, 4} {
						button := w.control(parent, "BUTTON", "", 0x10000, 0, 0, 42, 42, id)
						user.NewProc("SetFocus").Call(button)
						if focus, _, _ := user.NewProc("GetFocus").Call(); focus != button {
							t.Fatal("could not focus synthetic header button")
						}
						dc, dispose := clientRenderCanvas(t, p.px(42), p.px(42))
						defer dispose()
						item := clientDrawItem{ControlType: 4, ControlID: uint32(id), Window: button, DC: dc}
						item.Rect.Right, item.Rect.Bottom = p.px32(42), p.px32(42)
						for _, state := range []struct {
							name   string
							action uintptr
							flags  uint32
							color  uint32
						}{
							{"pointer-hidden", 1, 0x10, p.colors.Header},
							{"keyboard-visible", 2, 0x10, p.colors.HeaderAccent},
							{"native-no-focus-rect", 2, 0x210, p.colors.Header},
						} {
							send.Call(parent, 0x127, state.action|(1<<16), 0)
							item.ItemState = state.flags
							if !p.drawControl(uintptr(unsafe.Pointer(&item))) {
								t.Fatal("header button was not painted")
							}
							clientGDI.NewProc("GdiFlush").Call()
							for px := p.px(12); px < p.px(30); px++ {
								got, _, _ := clientGDI.NewProc("GetPixel").Call(dc, uintptr(px), uintptr(p.px(4)))
								if uint32(got) != state.color {
									t.Errorf("button %d %s focus strip at x=%d: %#x, want %#x", id, state.name, px, got, state.color)
									break
								}
							}
						}
					}
				})
			}
		}
	}
}

func TestClientHeaderFocusFollowsPointerAndKeyboardAcrossRebuild(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p, err := newClientPresentation(96)
	if err != nil {
		t.Fatal(err)
	}
	defer p.close()
	x := -32000
	parent, _, err := createWindow.Call(0x08010000, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x82000000, uintptr(x), uintptr(x), 850, 712, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatal(err)
	}
	defer user.NewProc("DestroyWindow").Call(parent)
	w := &wizard{presentation: p, window: parent, edits: map[int]uintptr{}}
	first := w.control(parent, "BUTTON", "", 0x10000, 0, 0, 42, 42, 3)
	second := w.control(parent, "BUTTON", "", 0x10000, 50, 0, 42, 42, 4)
	clientSetFocusCues(parent, false)
	user.NewProc("SetFocus").Call(first)
	if clientKeyboardFocus(first) {
		t.Fatal("initial pointer mode exposed keyboard focus cues")
	}
	message := clientDialogMessage{Window: first, Message: 0x100, WParam: 9} // Tab.
	clientTrackFocusInput(parent, message.Window, message.Message, message.WParam)
	if handled, _, _ := user.NewProc("IsDialogMessageW").Call(parent, uintptr(unsafe.Pointer(&message))); handled == 0 {
		t.Fatal("Tab was not handled by native dialog navigation")
	}
	if !clientKeyboardFocus(second) {
		t.Fatal("Tab did not move visible keyboard focus to the theme button")
	}
	for _, pointer := range []bool{false, true} {
		if pointer {
			clientTrackFocusInput(parent, second, 0x201, 1)
			send.Call(second, 0x201, 1, 20|(20<<16))
			send.Call(second, 0x202, 0, 20|(20<<16))
			if clientKeyboardFocus(second) {
				t.Fatal("a pointer click retained keyboard focus cues")
			}
		}
		if err := p.setPresentation("en", !pointer); err != nil {
			t.Fatal(err)
		}
		w.rebuildPresentation()
		second, _, _ = user.NewProc("GetDlgItem").Call(parent, 4)
		focus, _, _ := user.NewProc("GetFocus").Call()
		if focus != second || clientKeyboardFocus(second) == pointer {
			t.Fatalf("presentation rebuild changed focus or input mode: pointer=%v focus=%#x want=%#x", pointer, focus, second)
		}
	}
	clientTrackFocusInput(parent, second, 0x100, 0x20)
	send.Call(second, 0x100, 0x20, 0)
	pressed, _, _ := send.Call(second, 0xf2, 0, 0) // BM_GETSTATE.
	send.Call(second, 0x101, 0x20, 0)
	if pressed&4 == 0 || !clientKeyboardFocus(second) {
		t.Fatal("Space did not retain native button activation and visible focus")
	}
}
