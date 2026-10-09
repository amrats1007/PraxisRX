//go:build windows

package main

import (
	"errors"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// TOOLINFOW includes pointer-sized native fields and the reserved member on
// both supported architectures. Tool captions contain action names only.
type wizardTipInfo struct {
	Size, Flags     uint32
	Window, ID      uintptr
	Rect            themeRect
	Instance        uintptr
	Text            *uint16
	Param, Reserved uintptr
}

type wizardTooltips struct {
	window, owner uintptr
	texts         map[int][]uint16
	lang          string
	dark          bool
	initialized   bool
}

var tooltipInitCommonControls = themeComctl32.NewProc("InitCommonControlsEx")

func newWizardTooltips(owner uintptr, controls map[int]uintptr) (tips *wizardTooltips, err error) {
	common := struct{ Size, Classes uint32 }{8, 0x00ff}
	if ok, _, _ := tooltipInitCommonControls.Call(uintptr(unsafe.Pointer(&common))); ok == 0 {
		return nil, errors.New("initialize setup tooltips")
	}
	hwnd, _, _ := procCreateWindow.Call(0x08000088, uintptr(unsafe.Pointer(utf16ptr("tooltips_class32"))), 0, 0x80000003, 0, 0, 0, 0, owner, 0, 0, 0)
	if hwnd == 0 {
		return nil, errors.New("create setup tooltips")
	}
	tips = &wizardTooltips{window: hwnd, owner: owner, texts: map[int][]uint16{}}
	defer func() {
		if err != nil {
			procDestroyWindow.Call(hwnd)
		}
	}()
	procSendMessage.Call(hwnd, 0x0418, 0, 360) // TTM_SETMAXTIPWIDTH
	for _, id := range []int{controlLanguage, controlTheme, controlCopyPhrase, controlShowPhrase, controlCopy} {
		text, e := windows.UTF16FromString(windowText(controls[id]))
		if e != nil {
			return tips, e
		}
		tips.texts[id] = text
		info := wizardTipInfo{Flags: 0x11, Window: owner, ID: controls[id], Text: &text[0]}
		// V2 omits the unused reserved member. It is accepted by the default
		// Windows common-control activation as well as a version-6 activation.
		info.Size = uint32(unsafe.Offsetof(info.Reserved))
		if ok, _, _ := procSendMessage.Call(hwnd, 0x0432, 0, uintptr(unsafe.Pointer(&info))); ok == 0 {
			return tips, errors.New("register setup icon tooltip")
		}
	}
	runtime.KeepAlive(tips)
	return tips, nil
}

func (tips *wizardTooltips) Update(t *wizardTheme, controls map[int]uintptr) {
	if tips == nil || t == nil {
		return
	}
	changed := !tips.initialized || tips.lang != t.Language || tips.dark != t.Dark
	for id, old := range tips.texts {
		if decodeWindowText(old) != windowText(controls[id]) {
			changed = true
		}
	}
	if !changed {
		return
	}
	procSendMessage.Call(tips.window, 0x041c, 0, 0) // pop previous-language tooltip
	empty := utf16ptr("")
	themeSetWindowTheme.Call(tips.window, uintptr(unsafe.Pointer(empty)), uintptr(unsafe.Pointer(empty)))
	runtime.KeepAlive(empty)
	procSendMessage.Call(tips.window, 0x0030, t.TextFont(), 1)
	procSendMessage.Call(tips.window, 0x0413, uintptr(t.Colors.Surface), 0)
	procSendMessage.Call(tips.window, 0x0414, uintptr(t.Colors.Text), 0)
	for id := range tips.texts {
		text, _ := windows.UTF16FromString(windowText(controls[id]))
		tips.texts[id] = text
		flags := uint32(0x11) // TTF_IDISHWND | TTF_SUBCLASS
		if t.Language == "ar" {
			flags |= 0x4
		} // TTF_RTLREADING, no mirrored tooltip window
		buffer := make([]uint16, 512)
		info := wizardTipInfo{Window: tips.owner, ID: controls[id], Text: &buffer[0]}
		info.Size = uint32(unsafe.Offsetof(info.Reserved))
		// Preserve native properties established by TTM_ADDTOOL.
		if ok, _, _ := procSendMessage.Call(tips.window, 0x0435, 0, uintptr(unsafe.Pointer(&info))); ok == 0 {
			if t.controlError == nil {
				t.controlError = errors.New("read setup icon tooltip")
			}
			continue
		}
		info.Flags = (info.Flags &^ 0x4) | flags
		info.Text = &text[0]
		procSendMessage.Call(tips.window, 0x0436, 0, uintptr(unsafe.Pointer(&info))) // TTM_SETTOOLINFOW
		runtime.KeepAlive(buffer)
	}
	tips.lang, tips.dark, tips.initialized = t.Language, t.Dark, true
	runtime.KeepAlive(tips)
}
