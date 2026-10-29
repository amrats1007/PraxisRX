//go:build windows

package main

func (p *clientPresentation) outline(dc uintptr, bounds clientRect, radius int, color uint32) {
	pen, _, _ := clientGDI.NewProc("CreatePen").Call(0, uintptr(max(1, p.px(1))), uintptr(color))
	if pen == 0 {
		return
	}
	brush, _, _ := clientGDI.NewProc("GetStockObject").Call(5) // NULL_BRUSH.
	oldPen, _, _ := clientGDI.NewProc("SelectObject").Call(dc, pen)
	oldBrush, _, _ := clientGDI.NewProc("SelectObject").Call(dc, brush)
	clientGDI.NewProc("RoundRect").Call(dc, uintptr(bounds.Left), uintptr(bounds.Top), uintptr(bounds.Right), uintptr(bounds.Bottom), uintptr(p.px(radius*2)), uintptr(p.px(radius*2)))
	clientGDI.NewProc("SelectObject").Call(dc, oldBrush)
	clientGDI.NewProc("SelectObject").Call(dc, oldPen)
	clientGDI.NewProc("DeleteObject").Call(pen)
}

// These symbols are drawn at the current DPI and need no external runtime or
// additional raster assets. Bounds include the quiet background around the icon.
func (p *clientPresentation) line(dc uintptr, x1, y1, x2, y2 int, color uint32, width int) {
	pen, _, _ := clientGDI.NewProc("CreatePen").Call(0, uintptr(max(1, p.px(width))), uintptr(color))
	if pen == 0 {
		return
	}
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, pen)
	clientGDI.NewProc("MoveToEx").Call(dc, uintptr(x1), uintptr(y1), 0)
	clientGDI.NewProc("LineTo").Call(dc, uintptr(x2), uintptr(y2))
	clientGDI.NewProc("SelectObject").Call(dc, old)
	clientGDI.NewProc("DeleteObject").Call(pen)
}

func (p *clientPresentation) noticeAppearance(kind string, destructive bool) (uint32, string) {
	if kind == "error" || destructive {
		color := uint32(0x004444b9)
		if p.dark {
			color = 0x009e9eff
		}
		return color, "warning"
	}
	if kind == "success" {
		return p.colors.Teal, "check"
	}
	if kind == "confirm" {
		return p.colors.Teal, "shield"
	}
	return p.colors.Teal, "info"
}

func (p *clientPresentation) drawSymbol(dc uintptr, r clientRect, symbol string, color uint32) {
	x, y := int(r.Left+r.Right)/2, int(r.Top+r.Bottom)/2
	u := func(n int) int { return p.px(n) }
	line := func(a, b, c, d int) { p.line(dc, x+u(a), y+u(b), x+u(c), y+u(d), color, 2) }
	switch symbol {
	case "check":
		line(-8, 0, -2, 6)
		line(-2, 6, 9, -7)
	case "shield":
		line(-9, -7, 0, -11)
		line(0, -11, 9, -7)
		line(9, -7, 8, 3)
		line(8, 3, 0, 11)
		line(0, 11, -8, 3)
		line(-8, 3, -9, -7)
		line(-4, 0, -1, 3)
		line(-1, 3, 5, -3)
	case "host":
		p.rounded(dc, clientRect{int32(x - u(9)), int32(y - u(8)), int32(x + u(9)), int32(y + u(5))}, 2, p.colors.Surface, color)
		line(0, 5, 0, 10)
		line(-5, 10, 5, 10)
	case "network":
		line(0, -5, 0, 3)
		line(-9, 3, 9, 3)
		line(-9, 3, -9, 8)
		line(9, 3, 9, 8)
		line(0, 3, 0, 8)
		line(-3, -8, 3, -8)
	case "warning":
		line(0, -10, -10, 8)
		line(-10, 8, 10, 8)
		line(10, 8, 0, -10)
		line(0, -4, 0, 2)
		line(0, 5, 0, 7)
	default:
		line(0, -8, 0, -6)
		line(0, -2, 0, 8)
		line(-3, 8, 3, 8)
	}
}
