//go:build windows

package main

import (
	"runtime"
	"testing"
)

func TestNetworkDialogKeyboardActionUsesSameValidationAsClick(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", true)
	d, err := newSetupDialog(w, w.window, uiText(w.lang, "networkTitle"), "", true, setupDialogCopy{headingKey: "networkHeading", detailsKey: "networkDetails", dismissKey: "networkCancel", actionKey: "networkApply"})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	validated := 0
	d.canAction = func() bool { validated++; return false }
	if !d.handleInput(&message{Window: d.actionButton, Message: 0x100, WParam: 13}) || d.closed || validated != 1 {
		t.Fatalf("keyboard bypassed validation: closed=%v validations=%d", d.closed, validated)
	}
	d.canAction = func() bool { validated++; return true }
	if !d.handleInput(&message{Window: d.actionButton, Message: 0x100, WParam: 13}) || !d.closed || d.choice != setupDialogAction || validated != 2 {
		t.Fatal("valid keyboard action not applied")
	}
}
