//go:build windows

package main

import "time"

const copyFeedbackDuration = time.Second

var (
	copySetTimer  = user32.NewProc("SetTimer")
	copyKillTimer = user32.NewProc("KillTimer")
)

// Keep clipboard I/O at the action boundary. Only a successful write starts
// confirmation; no private value is stored in the feedback state.
func (w *wizard) copyPrivateAction(id int, writer func(uintptr, string) error) error {
	if value := w.privateCopyValue(id); value != "" {
		if err := writer(w.window, value); err != nil {
			return err
		}
		w.showCopyFeedback(id)
	}
	return nil
}

func (w *wizard) showCopyFeedback(id int) {
	button := w.controls[id]
	if w.window == 0 || w.theme == nil || button == 0 || (id != controlCopyPhrase && id != controlCopy) {
		return
	}
	if timer, _, _ := copySetTimer.Call(w.window, uintptr(id), uintptr(copyFeedbackDuration/time.Millisecond), 0); timer == 0 {
		return
	}
	if w.theme.copiedButtons == nil {
		w.theme.copiedButtons = make(map[uintptr]time.Time, 2)
	}
	w.theme.copiedButtons[button] = time.Now().Add(copyFeedbackDuration)
	themeInvalidateRect.Call(button, 0, 0)
	themeUpdateWindow.Call(button)
}

func (w *wizard) handleCopyFeedbackTimer(id uintptr) bool {
	if w.window == 0 || w.theme == nil || (id != controlCopyPhrase && id != controlCopy) {
		return false
	}
	button := w.controls[int(id)]
	until, active := w.theme.copiedButtons[button]
	if active {
		// Resetting a native timer does not remove an already queued WM_TIMER.
		// An old notification must not clear a newer click's confirmation.
		if remaining := time.Until(until); remaining > 0 {
			milliseconds := (remaining + time.Millisecond - 1) / time.Millisecond
			copySetTimer.Call(w.window, id, uintptr(milliseconds), 0)
			return true
		}
		delete(w.theme.copiedButtons, button)
		themeInvalidateRect.Call(button, 0, 0)
		themeUpdateWindow.Call(button)
	}
	copyKillTimer.Call(w.window, id)
	return true
}

func (w *wizard) stopCopyFeedback() {
	for _, id := range []int{controlCopyPhrase, controlCopy} {
		if w.window != 0 {
			copyKillTimer.Call(w.window, uintptr(id))
		}
		if w.theme != nil {
			button := w.controls[id]
			if _, active := w.theme.copiedButtons[button]; active {
				delete(w.theme.copiedButtons, button)
				themeInvalidateRect.Call(button, 0, 0)
			}
		}
	}
}
