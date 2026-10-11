//go:build windows

package main

import (
	"fmt"
	"math"
	"sync"
)

var setupBrandFrameCache = struct {
	sync.Mutex
	pixels map[setupBrandKey][]byte
}{pixels: make(map[setupBrandKey][]byte)}

// Match the original web badge's 145-degree gradient, 14px corners and inset
// lighting. Rasterize once per theme/DPI; AlphaBlend preserves smooth corners
// without GDI's flat fills or a separate lower shadow strip. All pixels stay
// inside the reserved 44px box, keeping native name/version spacing intact.
func setupBrandFramePixels(dark bool, size int) ([]byte, error) {
	if size < 1 || size > 1254 {
		return nil, fmt.Errorf("unsupported setup brand frame size %d", size)
	}
	key := setupBrandKey{dark: dark, size: size}
	setupBrandFrameCache.Lock()
	defer setupBrandFrameCache.Unlock()
	if pixels, ok := setupBrandFrameCache.pixels[key]; ok {
		return pixels, nil
	}
	start, end, border := uint32(0x00ff_fdfa), uint32(0x00f3_eee5), uint32(0x00df_d7c6)
	highlight, shade := uint32(0x00ff_ffff), uint32(0x004e_3317)
	highlightOpacity, shadeOpacity := .85, 20.0/255
	if dark {
		start, end, border = 0x005b_462d, 0x003d_2b17, 0x0075_6045
		highlight, shade = 0x00e5_d5b6, 0x0021_1406
		highlightOpacity, shadeOpacity = 46.0/255, 102.0/255
	}
	pixels := make([]byte, size*size*4)
	const samples = 4
	const sampleCount = samples * samples
	scale := 44.0 / float64(size)
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var sum [4]float64
			for sy := 0; sy < samples; sy++ {
				for sx := 0; sx < samples; sx++ {
					fx := (float64(x) + (float64(sx)+.5)/samples) * scale
					fy := (float64(y) + (float64(sy)+.5)/samples) * scale
					distance, nx, ny := setupBrandFrameDistance(fx, fy)
					if distance > 0 {
						continue
					}
					color := border
					if distance <= -1 {
						// CSS angles start upwards: 145deg runs toward the lower right.
						gradient := (fx*.573576436 + fy*.819152044) / (44 * (.573576436 + .819152044))
						color = themeBlend(start, end, uint32(math.Round(gradient*255)))
						depth := -distance - 1
						light := math.Max(0, -nx-ny) * highlightOpacity * math.Exp(-depth*depth/(2*.7*.7))
						shadow := math.Max(0, nx*.65+ny) * shadeOpacity * math.Exp(-depth*depth/(2*1.7*1.7))
						color = themeBlend(color, highlight, uint32(math.Round(math.Min(light, 1)*255)))
						color = themeBlend(color, shade, uint32(math.Round(math.Min(shadow, 1)*255)))
					}
					for channel := 0; channel < 3; channel++ {
						sum[channel] += float64((color >> (channel * 8)) & 255)
					}
					sum[3] += 255
				}
			}
			index := (y*size + x) * 4
			pixels[index] = byte(math.Round(sum[2] / sampleCount))
			pixels[index+1] = byte(math.Round(sum[1] / sampleCount))
			pixels[index+2] = byte(math.Round(sum[0] / sampleCount))
			pixels[index+3] = byte(math.Round(sum[3] / sampleCount))
		}
	}
	setupBrandFrameCache.pixels[key] = pixels
	return pixels, nil
}

// Signed distance and outward normal for the web badge's rounded square. The
// normal lets the same bevel follow each curved corner without visible seams.
func setupBrandFrameDistance(x, y float64) (distance, nx, ny float64) {
	x, y = x-22, y-22
	qx, qy := math.Abs(x)-8, math.Abs(y)-8
	ox, oy := math.Max(qx, 0), math.Max(qy, 0)
	length := math.Hypot(ox, oy)
	distance = length + math.Min(math.Max(qx, qy), 0) - 14
	if length > 0 {
		nx, ny = math.Copysign(ox/length, x), math.Copysign(oy/length, y)
	} else if qx > qy {
		nx = math.Copysign(1, x)
	} else {
		ny = math.Copysign(1, y)
	}
	return distance, nx, ny
}
