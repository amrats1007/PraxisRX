//go:build windows

package main

import (
	"fmt"
	"runtime"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

// The native combo redraws its selection field through WM_DRAWITEM after a
// keyboard or mouse selection, separately from the control's WM_PAINT path.
// Its ODS_COMBOBOXEDIT notification must keep the same collapsed appearance.
func TestNetworkComboClosedSelectionRedrawPreservesSurface(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			for _, dpi := range []int{96, 144} {
				t.Run(fmt.Sprintf("%s/dark%t/dpi%d", language, dark, dpi), func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					d, combo := networkComboTestDialog(t, language, dark, dpi)
					defer d.Close()
					procSendMessage.Call(combo, 0x14e, 1, 0) // CB_SETCURSEL
					procSendMessage.Call(d.window, wmCommand, uintptr(networkAdapterControl)|(1<<16), combo)
					var bounds themeRect
					themeGetClientRect.Call(combo, uintptr(unsafe.Pointer(&bounds)))
					dc, dispose := themeTestCanvas(t, int(bounds.Right), int(bounds.Bottom))
					defer dispose()
					procSendMessage.Call(combo, 0x317, dc, 0xe) // WM_PRINT, client + background
					before := networkComboTestPixels(dc, bounds)
					info := networkComboTestInfo{Size: uint32(unsafe.Sizeof(networkComboTestInfo{}))}
					if ok, _, err := user32.NewProc("GetComboBoxInfo").Call(combo, uintptr(unsafe.Pointer(&info))); ok == 0 {
						t.Fatalf("get native combo selection rectangle: %v", err)
					}
					erasedBrush, _, _ := themeCreateSolidBrush.Call(0x00cc33ff)
					if erasedBrush == 0 {
						t.Fatal("create contrasting selection field brush")
					}
					defer procDeleteObject.Call(erasedBrush)
					for _, state := range []uint32{0x1000, 0x1001, 0x1011} { // ODS_COMBOBOXEDIT, SELECTED, FOCUS
						// Match a native partial redraw: Win32 may erase its item
						// rectangle and restrict the drawing DC to that rectangle.
						// A callback that merely ignores the notification cannot
						// satisfy this check by preserving the previous pixels.
						procSendMessage.Call(combo, 0x317, dc, 0xe)
						saved, _, _ := themeSaveDC.Call(dc)
						if saved == 0 {
							t.Fatal("save native selection drawing context")
						}
						gdi32.NewProc("IntersectClipRect").Call(dc, uintptr(info.Item.Left), uintptr(info.Item.Top), uintptr(info.Item.Right), uintptr(info.Item.Bottom))
						themeFillRect.Call(dc, uintptr(unsafe.Pointer(&info.Item)), erasedBrush)
						item := drawItemInfo{ControlType: 3, ControlID: networkAdapterControl, ItemID: 1, ItemAction: 1, ItemState: state, Window: combo, HDC: dc, Rect: info.Item}
						if handled, _, _ := procSendMessage.Call(d.window, themeWMDrawItem, networkAdapterControl, uintptr(unsafe.Pointer(&item))); handled == 0 {
							themeRestoreDC.Call(dc, saved)
							t.Fatal("native collapsed combo redraw was not handled")
						}
						themeRestoreDC.Call(dc, saved)
						after := networkComboTestPixels(dc, bounds)
						changed, soft := 0, 0
						for i, pixel := range after {
							if pixel != before[i] {
								changed++
							}
							if pixel == uintptr(d.theme.Colors.Soft) {
								soft++
							}
						}
						if changed != 0 {
							t.Errorf("native collapsed selection redraw state%#x changed%d pixels, including%d list-selection-fill pixels", state, changed, soft)
						}
					}
				})
			}
		}
	}
}

func TestNetworkComboDropdownSelectedRowKeepsHighlight(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dark := range []bool{false, true} {
		d, combo := networkComboTestDialog(t, "ar", dark, 96)
		bounds := themeRect{Right: 350, Bottom: 38}
		dc, dispose := themeTestCanvas(t, int(bounds.Right), int(bounds.Bottom))
		for _, selected := range []bool{false, true} {
			state, want := uint32(0), d.theme.Colors.Surface
			if selected {
				state, want = 1, d.theme.Colors.Soft
			}
			item := drawItemInfo{ControlType: 3, ControlID: networkAdapterControl, ItemID: 1, ItemAction: 1, ItemState: state, Window: combo, HDC: dc, Rect: bounds}
			if handled, _, _ := procSendMessage.Call(d.window, themeWMDrawItem, networkAdapterControl, uintptr(unsafe.Pointer(&item))); handled == 0 {
				t.Fatal("native dropdown row draw was not handled")
			}
			if pixel, _, _ := themeGetPixel.Call(dc, 5, 5); pixel != uintptr(want) {
				t.Errorf("dark%t selected%t dropdown fill =%#x, want%#x", dark, selected, pixel, want)
			}
		}
		dispose()
		d.Close()
	}
}

func TestNetworkComboKeyboardSwitchUpdatesAdapterFields(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	d, combo := networkComboTestDialog(t, "ar", false, 120)
	defer d.Close()
	get := func(id int) uintptr {
		h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
		return h
	}
	for _, change := range []struct {
		key    uintptr
		index  uintptr
		ip     string
		public bool
	}{{0x28, 1, "198.51.100.10", false}, {0x26, 0, "192.0.2.10", true}, {0x28, 1, "198.51.100.10", false}} {
		// Native COMBOBOX generates CBN_SELCHANGE itself. No synthetic parent
		// notification or form callback is invoked by this keyboard check.
		procSendMessage.Call(combo, 0x100, change.key, 0)
		procSendMessage.Call(combo, 0x101, change.key, 0)
		selected, _, _ := procSendMessage.Call(combo, 0x147, 0, 0)
		if selected != change.index || windowText(get(networkIPControl)) != change.ip || windowText(get(networkAddressControl)) != change.ip {
			t.Fatalf("native keyboard adapter switch selected%v: editable%s current%s, wantindex%v IP%s", selected, windowText(get(networkIPControl)), windowText(get(networkAddressControl)), change.index, change.ip)
		}
		if windowEnabled(get(networkPrivateControl)) != change.public || checked(get(networkPrivateControl)) {
			t.Fatal("native keyboard adapter switch lost profile-specific Private opt-in state")
		}
	}
}

type networkComboTestInfo struct {
	Size              uint32
	Item, Button      themeRect
	ButtonState       uint32
	Combo, Edit, List uintptr
}

func networkComboTestDialog(t *testing.T, language string, dark bool, dpi int) (*setupErrorDialog, uintptr) {
	t.Helper()
	theme, err := newWizardTheme(dpi)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(theme.Close)
	if err = theme.SetPresentation(language, dark); err != nil {
		t.Fatal(err)
	}
	adapters := []setup.NetworkAdapter{
		{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi", Description: "Wireless adapter", Snapshot: setup.NetworkSnapshot{Category: "Public", IPv4: []setup.NetworkAddress{{Address: "192.0.2.10", PrefixLength: 24}}}},
		{GUID: "22222222-3333-4444-5555-666666666666", Name: "Ethernet", Description: "Ethernet adapter", Snapshot: setup.NetworkSnapshot{Category: "Private", IPv4: []setup.NetworkAddress{{Address: "198.51.100.10", PrefixLength: 24}}}},
	}
	d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: language, dark: dark}, adapters, nil, true, themeRect{Right: 3840, Bottom: 2160})
	if err != nil {
		t.Fatal(err)
	}
	combo, _, _ := user32.NewProc("GetDlgItem").Call(d.window, networkAdapterControl)
	return d, combo
}

func networkComboTestPixels(dc uintptr, bounds themeRect) []uintptr {
	pixels := make([]uintptr, 0, int(bounds.Right*bounds.Bottom))
	for y := int32(0); y < bounds.Bottom; y++ {
		for x := int32(0); x < bounds.Right; x++ {
			pixel, _, _ := themeGetPixel.Call(dc, uintptr(x), uintptr(y))
			pixels = append(pixels, pixel)
		}
	}
	return pixels
}
