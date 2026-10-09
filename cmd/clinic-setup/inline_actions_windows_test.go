//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"
)

func TestPrivateActionsAreBesideMatchingNativeFieldsInBothLanguages(t *testing.T) {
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
	for _, lang := range []string{"ar", "en"} {
		if err := w.setPresentation(lang, false); err != nil {
			t.Fatal(err)
		}
		bounds := func(id int) themeRect {
			var rect themeRect
			if ok, _, _ := snapshotGetWindowRect.Call(w.controls[id], uintptr(unsafe.Pointer(&rect))); ok == 0 {
				t.Fatal("native action bounds unavailable")
			}
			return rect
		}
		for _, pair := range [][2]int{{controlPassphrase, controlCopyPhrase}, {controlPassphrase, controlShowPhrase}, {controlToken, controlCopy}} {
			field, action := bounds(pair[0]), bounds(pair[1])
			if action.Top > field.Top || action.Bottom < field.Bottom || (action.Left < field.Right && action.Right > field.Left) {
				t.Fatalf("%s private action %d is below or overlaps its field", lang, pair[1])
			}
			if (lang == "ar" && action.Right >= field.Left) || (lang == "en" && action.Left <= field.Right) {
				t.Fatalf("%s private action %d does not follow the mirrored field row", lang, pair[1])
			}
		}
	}
}
