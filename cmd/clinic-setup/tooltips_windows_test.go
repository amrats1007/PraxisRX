//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestTooltipNativeStructureLayout(t *testing.T) {
	want, textOffset := uintptr(48), uintptr(36)
	if unsafe.Sizeof(uintptr(0)) == 8 {
		want, textOffset = 72, 48
	}
	if unsafe.Sizeof(wizardTipInfo{}) != want || unsafe.Offsetof(wizardTipInfo{}.Text) != textOffset {
		t.Fatal("tooltip native pointer layout is incorrect")
	}
}

func TestNativeIconTooltipsFollowLanguageRevealAndPaletteWithoutSecrets(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := &wizard{preview: true, controls: map[int]uintptr{}, plan: previewSyntheticPlan(true)}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
	applyPreviewState(w, "complete")
	if w.tips == nil {
		t.Fatal("native icon controls have no explanatory tooltips")
	}
	for _, choice := range []struct {
		lang string
		dark bool
	}{{"ar", false}, {"en", true}, {"ar", true}} {
		if err := w.setPresentation(choice.lang, choice.dark); err != nil {
			t.Fatal(err)
		}
		if w.phraseVisible {
			w.togglePhraseVisibility()
		}
		w.togglePhraseVisibility()
		if mask, _, _ := procSendMessage.Call(w.controls[controlPassphrase], 0x00d2, 0, 0); mask != 0 {
			t.Fatal("reveal action did not reveal the selected phrase field")
		}
		if mask, _, _ := procSendMessage.Call(w.controls[controlToken], 0x00d2, 0, 0); mask == 0 {
			t.Fatal("phrase reveal exposed the setup token")
		}
		runtime.GC()
		for _, id := range []int{controlLanguage, controlTheme, controlCopyPhrase, controlShowPhrase, controlCopy} {
			buffer := make([]uint16, 512)
			info := wizardTipInfo{Window: w.window, ID: w.controls[id], Text: &buffer[0]}
			info.Size = uint32(unsafe.Offsetof(info.Reserved))
			if ok, _, _ := procSendMessage.Call(w.tips.window, 0x0435, 0, uintptr(unsafe.Pointer(&info))); ok == 0 {
				t.Fatal("native tooltip registration lost")
			}
			if info.Window != w.window || info.ID != w.controls[id] || info.Text == nil {
				t.Fatal("tooltip ownership lost")
			}
			text := decodeWindowText(buffer)
			if text != windowText(w.controls[id]) || text == "" || strings.Contains(text, snapshotDummyPhrase) || strings.Contains(text, snapshotDummyToken) {
				t.Fatal("tooltip action name changed or exposed credential")
			}
			if (info.Flags&0x4 != 0) != (choice.lang == "ar") {
				t.Fatal("tooltip reading direction does not follow language")
			}
		}
		if font, _, _ := procSendMessage.Call(w.tips.window, 0x0031, 0, 0); font != w.theme.TextFont() {
			t.Fatal("tooltip font does not follow language")
		}
		if color, _, _ := procSendMessage.Call(w.tips.window, 0x0417, 0, 0); uint32(color) != w.theme.Colors.Text {
			t.Fatal("tooltip text does not follow theme")
		}
	}
	w.togglePhraseVisibility()
	if mask, _, _ := procSendMessage.Call(w.controls[controlPassphrase], 0x00d2, 0, 0); mask == 0 || w.phraseVisible {
		t.Fatal("hide action failed to restore private masking")
	}
}
