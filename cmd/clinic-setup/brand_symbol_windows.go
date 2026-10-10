//go:build windows

package main

import (
	"bytes"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"sync"
)

const setupBrandBox = 44
const setupBrandGap = 4

var setupBrandSources [2]struct {
	once sync.Once
	rgba *image.RGBA
	err  error
}

var setupBrandCache = struct {
	sync.Mutex
	pixels map[setupBrandKey][]byte
}{pixels: make(map[setupBrandKey][]byte)}

type setupBrandKey struct {
	dark bool
	size int
}

func setupBrandSource(dark bool) (*image.RGBA, error) {
	index, name := 0, "light"
	if dark {
		index, name = 1, "dark"
	}
	source := &setupBrandSources[index]
	source.once.Do(func() {
		data, err := setupBrandAssets.ReadFile("assets/brand/praxisrx-symbol-" + name + ".png")
		if err != nil {
			source.err = fmt.Errorf("read embedded setup brand %s: %w", name, err)
			return
		}
		decoded, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			source.err = fmt.Errorf("decode embedded setup brand %s: %w", name, err)
			return
		}
		bounds := decoded.Bounds()
		if bounds.Dx() != bounds.Dy() || bounds.Dx() < 1 {
			source.err = fmt.Errorf("embedded setup brand %s must be square", name)
			return
		}
		// RGBA stores premultiplied channels; retain the selected PNG's colors
		// and alpha rather than tinting it as an action-icon mask.
		source.rgba = image.NewRGBA(image.Rect(0, 0, bounds.Dx(), bounds.Dy()))
		draw.Draw(source.rgba, source.rgba.Bounds(), decoded, bounds.Min, draw.Src)
	})
	return source.rgba, source.err
}

// setupBrandPixels returns immutable cached premultiplied BGRA pixels. Only the
// AlphaBlend renderer consumes them; it copies them into its temporary DIB.
func setupBrandPixels(dark bool, size int) ([]byte, error) {
	source, err := setupBrandSource(dark)
	if err != nil {
		return nil, err
	}
	width := source.Bounds().Dx()
	if size < 1 || size > width {
		return nil, fmt.Errorf("unsupported setup brand size %d", size)
	}
	key := setupBrandKey{dark: dark, size: size}
	setupBrandCache.Lock()
	defer setupBrandCache.Unlock()
	if pixels, ok := setupBrandCache.pixels[key]; ok {
		return pixels, nil
	}
	pixels := make([]byte, size*size*4)
	area := int64(width * width)
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			left, right := x*width, (x+1)*width
			top, bottom := y*width, (y+1)*width
			var sums [4]int64
			for sy := top / size; sy < (bottom+size-1)/size; sy++ {
				wy := min(bottom, (sy+1)*size) - max(top, sy*size)
				for sx := left / size; sx < (right+size-1)/size; sx++ {
					wx := min(right, (sx+1)*size) - max(left, sx*size)
					i := sy*source.Stride + sx*4
					weight := int64(wx * wy)
					for channel := range sums {
						sums[channel] += int64(source.Pix[i+channel]) * weight
					}
				}
			}
			i := (y*size + x) * 4
			pixels[i] = byte((sums[2] + area/2) / area)
			pixels[i+1] = byte((sums[1] + area/2) / area)
			pixels[i+2] = byte((sums[0] + area/2) / area)
			pixels[i+3] = byte((sums[3] + area/2) / area)
		}
	}
	setupBrandCache.pixels[key] = pixels
	return pixels, nil
}

// Keep the slogan aligned with the name after reserving the leading logo box.
func (t *wizardTheme) brandTextBounds(bounds themeRect) themeRect {
	if t.Language == "ar" {
		bounds.Right -= t.px(setupBrandBox + setupBrandGap)
	} else {
		bounds.Left += t.px(setupBrandBox + setupBrandGap)
	}
	return bounds
}

func (t *wizardTheme) drawBrandSymbol(dc uintptr, bounds themeRect) {
	size := int(t.px(setupBrandBox))
	if t.Language == "ar" {
		bounds.Left = bounds.Right - int32(size)
	} else {
		bounds.Right = bounds.Left + int32(size)
	}
	// Draw the badge behind the selected PNG, using its existing transparent
	// padding. Keep all layers within the reserved box so language changes do
	// not move the name/version or mirror the monogram.
	frame := bounds
	frame.Top = bounds.Top + (bounds.Bottom-bounds.Top-int32(size))/2
	frame.Bottom = frame.Top + int32(size)
	frame.Left += t.px(1)
	frame.Top += t.px(1)
	frame.Right -= t.px(1)
	frame.Bottom -= t.px(1)
	t.rounded(dc, frame, 12, t.Colors.Shadow, t.Colors.Shadow, 1)
	frame.Bottom -= t.px(2)
	fill := themeBlend(t.Colors.Surface, t.Colors.Soft, 80)
	border := themeBlend(t.Colors.Border, t.Colors.Teal, 60)
	t.rounded(dc, frame, 12, fill, border, 1)
	frame.Left += t.px(1)
	frame.Top += t.px(1)
	frame.Right -= t.px(1)
	frame.Bottom -= t.px(1)
	// A thin bright inner rim and the lower shadow give the rounded face a
	// slight raised profile in both palettes without altering the PNG pixels.
	highlightAlpha := uint32(160)
	if t.Dark {
		highlightAlpha = 24
	}
	t.rounded(dc, frame, 11, fill, themeBlend(fill, 0x00ffffff, highlightAlpha), 1)
	pixels, err := setupBrandPixels(t.Dark, size)
	if err == nil {
		err = t.drawIconPixels(dc, bounds, size, pixels, false)
	}
	if err != nil && t.controlError == nil {
		t.controlError = err
	}
}
