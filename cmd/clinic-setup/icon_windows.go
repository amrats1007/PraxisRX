//go:build windows

package main

import (
	"bytes"
	"fmt"
	"image/png"
	"runtime"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	setupAlphaBlend = windows.NewLazySystemDLL("msimg32.dll").NewProc("AlphaBlend")
	setupIconOnce   sync.Once
	setupIconMasks  map[string][]uint8
	setupIconError  error
)

const setupIconSourceSize = 128

// validateSetupIcons catches damaged or incorrectly generated shipped assets.
// It loads only immutable Go masks; it owns no native handles or global fonts.
func validateSetupIcons() error {
	setupIconOnce.Do(func() {
		setupIconMasks = make(map[string][]uint8, 7)
		for _, name := range []string{"globe", "sun", "moon", "copy", "check", "eye", "eye-off"} {
			data, err := setupIconAssets.ReadFile("assets/icons/" + name + ".png")
			if err != nil {
				setupIconError = fmt.Errorf("read setup icon %s: %w", name, err)
				return
			}
			img, err := png.Decode(bytes.NewReader(data))
			if err != nil {
				setupIconError = fmt.Errorf("decode setup icon %s: %w", name, err)
				return
			}
			if img.Bounds().Dx() != setupIconSourceSize || img.Bounds().Dy() != setupIconSourceSize {
				setupIconError = fmt.Errorf("setup icon %s has incorrect dimensions", name)
				return
			}
			mask := make([]uint8, setupIconSourceSize*setupIconSourceSize)
			var ink, transparent int
			for y := 0; y < setupIconSourceSize; y++ {
				for x := 0; x < setupIconSourceSize; x++ {
					_, _, _, alpha := img.At(x, y).RGBA()
					mask[y*setupIconSourceSize+x] = uint8(alpha >> 8)
					if alpha != 0 {
						ink++
					} else {
						transparent++
					}
				}
			}
			if ink == 0 || transparent == 0 {
				setupIconError = fmt.Errorf("setup icon %s is not a transparent icon mask", name)
				return
			}
			setupIconMasks[name] = mask
		}
	})
	return setupIconError
}

func setupButtonIcon(id int, dark bool, label string) (string, bool) {
	switch id {
	case controlLanguage:
		return "globe", true
	case controlTheme:
		if dark {
			return "sun", true
		}
		return "moon", true
	case controlCopyPhrase, controlCopy:
		return "copy", true
	case controlShowPhrase:
		if label == uiText("ar", "hidePhrase") || label == uiText("en", "hidePhrase") {
			return "eye-off", true
		}
		return "eye", true
	default:
		return "", false
	}
}

// setupTintedIcon applies an area filter to a supersampled library mask.
// Pixels are premultiplied BGRA, the format required by Win32 AlphaBlend.
func setupTintedIcon(name string, size int, color uint32) ([]byte, error) {
	if err := validateSetupIcons(); err != nil {
		return nil, err
	}
	mask, ok := setupIconMasks[name]
	if !ok || size < 1 || size > setupIconSourceSize {
		return nil, fmt.Errorf("unsupported setup icon %s size %d", name, size)
	}
	pixels := make([]byte, size*size*4)
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			left, right, top, bottom := x*setupIconSourceSize, (x+1)*setupIconSourceSize, y*setupIconSourceSize, (y+1)*setupIconSourceSize
			var sum int
			for sy := top / size; sy < (bottom+size-1)/size; sy++ {
				wy := min(bottom, (sy+1)*size) - max(top, sy*size)
				for sx := left / size; sx < (right+size-1)/size; sx++ {
					wx := min(right, (sx+1)*size) - max(left, sx*size)
					sum += int(mask[sy*setupIconSourceSize+sx]) * wx * wy
				}
			}
			alpha := uint32((sum + setupIconSourceSize*setupIconSourceSize/2) / (setupIconSourceSize * setupIconSourceSize))
			index := (y*size + x) * 4
			pixels[index] = byte((((color>>16)&255)*alpha + 127) / 255)
			pixels[index+1] = byte((((color>>8)&255)*alpha + 127) / 255)
			pixels[index+2] = byte(((color&255)*alpha + 127) / 255)
			pixels[index+3] = byte(alpha)
		}
	}
	return pixels, nil
}

func (t *wizardTheme) drawButtonIcon(item *drawItemInfo, color uint32, pressed bool) bool {
	name, ok := t.buttonIcon(item)
	if !ok {
		return false
	}
	if name == "check" {
		color = t.Colors.Teal
	}
	// Match the application's preference controls, using the same Lucide paths.
	logicalSize := 20
	switch name {
	case "globe":
		logicalSize = 18
	case "moon", "sun":
		logicalSize = 19
	}
	size := int(t.px(logicalSize))
	pixels, err := setupTintedIcon(name, size, color)
	if err != nil {
		if t.controlError == nil {
			t.controlError = err
		}
		return true
	}
	if err = t.drawIconPixels(item.HDC, item.Rect, size, pixels, pressed); err != nil && t.controlError == nil {
		t.controlError = err
	}
	return true
}

func (t *wizardTheme) buttonIcon(item *drawItemInfo) (string, bool) {
	if item.ControlID == controlCopyPhrase || item.ControlID == controlCopy {
		if _, copied := t.copiedButtons[item.Window]; copied {
			return "check", true
		}
	}
	return setupButtonIcon(int(item.ControlID), t.Dark, windowText(item.Window))
}

// Every temporary GDI object is released before returning, including failure
// paths. Switching language/theme or repeatedly repainting keeps no bitmap DC.
func (t *wizardTheme) drawIconPixels(hdc uintptr, rect themeRect, size int, pixels []byte, pressed bool) error {
	info := themeBitmapInfo{Header: themeBitmapInfoHeader{Size: 40, Width: int32(size), Height: -int32(size), Planes: 1, BitCount: 32}}
	var bits uintptr
	bitmap, _, _ := themeCreateDIBSection.Call(hdc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bitmap == 0 || bits == 0 {
		if bitmap != 0 {
			procDeleteObject.Call(bitmap)
		}
		return fmt.Errorf("create setup icon bitmap")
	}
	defer procDeleteObject.Call(bitmap)
	procMoveMemory.Call(bits, uintptr(unsafe.Pointer(&pixels[0])), uintptr(len(pixels)))
	runtime.KeepAlive(pixels)
	dc, _, _ := themeCreateCompatibleDC.Call(hdc)
	if dc == 0 {
		return fmt.Errorf("create setup icon drawing context")
	}
	defer themeDeleteDC.Call(dc)
	old, _, _ := themeSelectObject.Call(dc, bitmap)
	if old == 0 || old == ^uintptr(0) {
		return fmt.Errorf("select setup icon bitmap")
	}
	defer themeSelectObject.Call(dc, old)
	x := rect.Left + (rect.Right-rect.Left-int32(size))/2
	y := rect.Top + (rect.Bottom-rect.Top-int32(size))/2
	if pressed {
		y += t.px(1)
	}
	// BLENDFUNCTION: AC_SRC_OVER, no flags, opaque constant alpha,
	// AC_SRC_ALPHA. Pack the four bytes into the API's by-value DWORD.
	if drawn, _, _ := setupAlphaBlend.Call(hdc, uintptr(x), uintptr(y), uintptr(size), uintptr(size), dc, 0, 0, uintptr(size), uintptr(size), 0x01ff0000); drawn == 0 {
		return fmt.Errorf("blend setup icon")
	}
	return nil
}
