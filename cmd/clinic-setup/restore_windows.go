//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

const (
	restoreArchiveControl = 5101
	restoreBrowseControl  = 5102
	restorePhraseControl  = 5103
	restoreShowControl    = 5104
)

type restoreForm struct {
	dialog        *setupErrorDialog
	controls      map[int]uintptr
	visible       bool
	result        setup.RestoreRequest
	chooseArchive func(uintptr, string) (string, error)
}

func (w *wizard) canRestoreClinic() bool {
	return !w.existing && !w.hostCompleted && !w.complete && !w.busy && w.updateSummary == nil
}

func (w *wizard) refreshRestoreAction() {
	h := w.controls[controlRestore]
	show := uintptr(0)
	if w.canRestoreClinic() {
		show = windows.SW_SHOWNA
	}
	procShowWindow.Call(h, show)
	enable(h, w.canRestoreClinic())
}

func (w *wizard) startRestore() {
	if !w.canRestoreClinic() {
		return
	}
	input, ok, err := selectRestore(w)
	if err != nil {
		showError(w.window, err.Error())
		return
	}
	if ok {
		w.startWithRestore(selectHostNetwork, showError, &input)
	}
}

func selectRestore(w *wizard) (setup.RestoreRequest, bool, error) {
	d, form, err := newRestoreDialog(w, false)
	if err != nil {
		return setup.RestoreRequest{}, false, err
	}
	defer d.Close()
	if err = d.runModal(); err != nil {
		return setup.RestoreRequest{}, false, err
	}
	return form.result, d.choice == setupDialogAction, nil
}

// A rejected phrase can fail before an owned journal exists. Retain only the
// chosen operation in the UI, never the phrase, so Retry cannot initialize a
// different empty clinic. Recorded completed restoration still resumes host
// provisioning without requiring the source or phrase again.
func (w *wizard) restoreInputForAttempt(input *setup.RestoreRequest, choose func(*wizard) (setup.RestoreRequest, bool, error)) (*setup.RestoreRequest, bool, error) {
	if input != nil {
		w.restoreMode = true
		return input, true, nil
	}
	pending := w.restoreMode && !w.existing
	if w.existing {
		var err error
		pending, err = setup.PendingRestore(w.plan)
		if err != nil {
			return nil, false, err
		}
	}
	if !pending {
		return nil, true, nil
	}
	request, accepted, err := choose(w)
	if err != nil || !accepted {
		return nil, false, err
	}
	w.restoreMode = true
	return &request, true, nil
}

func newRestoreDialog(w *wizard, preview bool) (_ *setupErrorDialog, _ *restoreForm, err error) {
	d, err := newSetupDialog(w, w.window, uiText(w.lang, "restoreTitle"), "", preview, setupDialogCopy{headingKey: "restoreTitle", detailsKey: "restoreDetails", dismissKey: "networkCancel", actionKey: "restoreStart", width: 640, minimumBodyHeight: 294, maximumBodyHeight: 294, dismissWidth: 90})
	if err != nil {
		return nil, nil, err
	}
	defer func() {
		if err != nil {
			d.Close()
		}
	}()
	d.customBody = true
	procShowWindow.Call(d.detail, 0)
	procShowWindow.Call(d.scroll, 0)
	form := &restoreForm{dialog: d, controls: map[int]uintptr{}, chooseArchive: chooseRestoreArchive}
	y := d.bodyTop + 10
	create := func(id int, class, text string, style uint32, x, y, width, height int) error {
		ex := uintptr(0)
		if w.lang == "ar" && class != "EDIT" {
			ex = 0x2000
			if class == "STATIC" {
				style |= 2
			}
		}
		h, _, e := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(utf16ptr(class))), uintptr(unsafe.Pointer(utf16ptr(text))), uintptr(windowsChild|windowsVisible|style), uintptr(d.theme.px(x)), uintptr(d.theme.px(y)), uintptr(d.theme.px(width)), uintptr(d.theme.px(height)), d.window, uintptr(id), 0, 0)
		if h == 0 {
			return fmt.Errorf("create restore input: %w", e)
		}
		form.controls[id] = h
		d.theme.StyleControl(id, h)
		if class == "EDIT" {
			procSendMessage.Call(h, 0x0030, d.theme.LatinFont, 0)
			// Single-line native EDIT controls paint at their top edge. Size
			// the native editor to its actual font line and center that editor
			// inside the unchanged parent-painted field frame.
			if lineHeight := statusEditLineHeight(h); lineHeight > 0 {
				top := d.theme.px(y) + (d.theme.px(height)-lineHeight)/2
				procMoveWindow.Call(h, uintptr(d.theme.px(x)), uintptr(top), uintptr(d.theme.px(width)), uintptr(lineHeight), 1)
			}
		}
		return nil
	}
	label := func(id int, key string, top, height int) error {
		return create(id, "STATIC", uiText(w.lang, key), 0x80|0x2000, 28, top, d.width-56, height)
	}
	if err = label(5110, "restoreArchive", y, 26); err != nil {
		return nil, nil, err
	}
	inputX, buttonX := 28, d.width-148
	if w.lang == "ar" {
		inputX, buttonX = 160, 28
	}
	if err = create(restoreArchiveControl, "EDIT", "", windowsTabstop|editAutoHScroll, inputX, y+36, d.width-188, 42); err != nil {
		return nil, nil, err
	}
	if err = create(restoreBrowseControl, "BUTTON", uiText(w.lang, "browse"), windowsTabstop|themeButtonOwnerDraw, buttonX, y+32, 120, 50); err != nil {
		return nil, nil, err
	}
	if err = label(5111, "restorePhrase", y+90, 26); err != nil {
		return nil, nil, err
	}
	if err = create(restorePhraseControl, "EDIT", "", windowsTabstop|editAutoHScroll|editPassword, inputX, y+126, d.width-188, 42); err != nil {
		return nil, nil, err
	}
	d.paintBody = func(dc uintptr) {
		for _, item := range []struct{ id, top int }{{restoreArchiveControl, y + 32}, {restorePhraseControl, y + 122}} {
			d.theme.DrawInputBorder(dc, themeRect{d.theme.px(inputX - 8), d.theme.px(item.top), d.theme.px(inputX + d.width - 180), d.theme.px(item.top + 50)}, KeyboardFocusVisible(form.controls[item.id]), false)
		}
	}
	if err = create(restoreShowControl, "BUTTON", uiText(w.lang, "restoreShow"), windowsTabstop|themeButtonOwnerDraw, buttonX, y+122, 120, 50); err != nil {
		return nil, nil, err
	}
	procSendMessage.Call(form.controls[restorePhraseControl], 0x00c5, 512, 0)
	procSendMessage.Call(form.controls[restorePhraseControl], 0x00cc, 0x25cf, 0)
	if err = label(5112, "restoreNotice", y+184, 90); err != nil {
		return nil, nil, err
	}
	d.canAction = func() bool {
		path := strings.TrimSpace(windowText(form.controls[restoreArchiveControl]))
		phrase := windowText(form.controls[restorePhraseControl])
		return filepath.IsAbs(path) && setup.ValidatePassphrase(phrase, phrase) == nil
	}
	d.onAction = func() {
		form.result = setup.RestoreRequest{Archive: strings.TrimSpace(windowText(form.controls[restoreArchiveControl])), Passphrase: windowText(form.controls[restorePhraseControl])}
		setText(form.controls[restorePhraseControl], "")
	}
	d.onCommand = func(command uintptr) bool {
		id := int(command & 0xffff)
		if uint32(command>>16) == 0 && id == restoreBrowseControl {
			// Focus changes queue parent/owner-drawn button paints. Complete
			// them before the native picker can block in shell initialization.
			procRedrawWindow.Call(d.window, 0, 0, 0x185) // INVALIDATE|ERASE|ALLCHILDREN|UPDATENOW
			defer procRedrawWindow.Call(d.window, 0, 0, 0x185)
			path, e := form.chooseArchive(d.window, w.lang)
			if e != nil && !preview {
				showError(d.window, uiText(w.lang, "restoreFileError"))
			}
			if path != "" {
				setText(form.controls[restoreArchiveControl], path)
			}
			return true
		}
		if uint32(command>>16) == 0 && id == restoreShowControl {
			form.togglePhrase()
			return true
		}
		if uint32(command>>16) == 0x300 && (id == restoreArchiveControl || id == restorePhraseControl) {
			enable(d.actionButton, d.canAction())
			return true
		}
		return false
	}
	enable(d.actionButton, false)
	return d, form, nil
}

func (f *restoreForm) togglePhrase() {
	f.visible = !f.visible
	mask := uintptr(0x25cf)
	key := "restoreShow"
	if f.visible {
		mask = 0
		key = "restoreHide"
	}
	procSendMessage.Call(f.controls[restorePhraseControl], 0x00cc, mask, 0)
	setText(f.controls[restoreShowControl], uiText(f.dialog.theme.Language, key))
	procInvalidate.Call(f.controls[restorePhraseControl], 0, 1)
}

// OPENFILENAMEW uses native pointer alignment on both x86 and x64.
type restoreOpenFileName struct {
	Size                         uint32
	Owner, Instance              uintptr
	Filter, CustomFilter         *uint16
	MaxCustomFilter, FilterIndex uint32
	File                         *uint16
	MaxFile                      uint32
	FileTitle                    *uint16
	MaxFileTitle                 uint32
	InitialDir, Title            *uint16
	Flags                        uint32
	FileOffset, ExtensionOffset  uint16
	DefaultExtension             *uint16
	CustomData, Hook             uintptr
	Template                     *uint16
	Reserved                     uintptr
	ReservedWord, FlagsEx        uint32
}

func chooseRestoreArchive(owner uintptr, language string) (string, error) {
	buffer := make([]uint16, 32768)
	filter := append([]uint16{'P', 'r', 'a', 'x', 'i', 's', 'R', 'X', ' ', 'Z', 'I', 'P', 0, '*', '.', 'z', 'i', 'p', 0, 'A', 'l', 'l', ' ', 'f', 'i', 'l', 'e', 's', 0, '*', '.', '*', 0}, 0)
	title := utf16ptr(uiText(language, "restoreArchive"))
	info := restoreOpenFileName{Owner: owner, Filter: &filter[0], File: &buffer[0], MaxFile: uint32(len(buffer)), Title: title, Flags: 0x00080000 | 0x00001000 | 0x00000800 | 0x00000008 | 0x02000000}
	info.Size = uint32(unsafe.Sizeof(info))
	dll := windows.NewLazySystemDLL("comdlg32.dll")
	ok, _, _ := dll.NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&info)))
	runtime.KeepAlive(buffer)
	runtime.KeepAlive(filter)
	runtime.KeepAlive(title)
	if ok == 0 {
		code, _, _ := dll.NewProc("CommDlgExtendedError").Call()
		if code != 0 {
			return "", errors.New("restore file picker failed")
		}
		return "", nil
	}
	path := windows.UTF16ToString(buffer)
	stat, err := os.Stat(path)
	if err != nil || !stat.Mode().IsRegular() {
		return "", errors.New("restore file is unavailable")
	}
	return path, nil
}
