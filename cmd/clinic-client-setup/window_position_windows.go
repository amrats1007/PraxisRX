//go:build windows

package main

func clientCenteredWindowPosition(work clientRect, width, height int) (int, int) {
	x := int(work.Left) + max(0, (int(work.Right-work.Left)-width)/2)
	y := int(work.Top) + max(0, (int(work.Bottom-work.Top)-height)/2)
	return x, y
}
