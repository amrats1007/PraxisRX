//go:build windows

package main

import "golang.org/x/sys/windows"

func (w *wizard) showCompletionFallback(show func(uintptr, string, string, uint32) int32) {
	main := localizedCompletionText(w.lang, w.result, w.plan.LAN, w.fingerprint)
	technical := localizedTechnicalDetailsText(w.lang, w.result, w.plan.LAN, w.fingerprint)
	flags := uint32(windows.MB_OK | windows.MB_ICONINFORMATION)
	if w.lang == "ar" {
		flags |= 0x00100000 | 0x00080000
	}
	if technical == "" {
		show(w.window, main, uiText(w.lang, "completionTitle"), flags)
		return
	}
	// Standard Windows dialogs remain a usable fallback when the custom
	// window cannot be created. Certificate details still require a choice.
	answer := show(w.window, main+"\r\n\r\n"+uiText(w.lang, "technicalPrompt"), uiText(w.lang, "completionTitle"), flags|windows.MB_YESNO)
	if answer == 6 { // IDYES
		show(w.window, technical, uiText(w.lang, "technicalDetails"), flags)
	}
}
