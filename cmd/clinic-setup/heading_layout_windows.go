//go:build windows

package main

import "github.com/misktech/praxisrx/internal/installerui"

type setupHeadingLayout struct {
	headingX, headingY, headingWidth, headingHeight int
	detailsY, detailsHeight, bodyTop                int
	headingInk, detailsInk                          installerui.Ink
}

func setupHeadingLayoutFor(t *wizardTheme, width int, heading, details string, languageSwitch bool) (setupHeadingLayout, error) {
	l := setupHeadingLayout{headingX: 28, headingWidth: width - 106}
	if t.Language == "ar" {
		l.headingX = 78
	}
	if languageSwitch {
		l.headingWidth = width - 156
		if t.Language == "ar" {
			l.headingX = 128
		}
	}
	flags := uint32(themeDrawTextWordWrap | themeDrawTextNoPrefix)
	if t.Language == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	var err error
	l.headingInk, err = installerui.MeasureInk(heading, t.HeadingTextFont(), int(t.px(l.headingWidth)), flags)
	if err != nil {
		return l, err
	}
	// A compact subtitle can begin alongside the close/language controls.
	// Reserve the same chrome gutter as the title for every wrapped line.
	l.detailsInk, err = installerui.MeasureInk(details, t.SmallTextFont(), int(t.px(l.headingWidth)), flags)
	if err != nil {
		return l, err
	}
	logical := func(pixels int) int { return (pixels*96 + t.DPI - 1) / t.DPI }
	l.headingY = 28
	l.headingHeight = logical(l.headingInk.VisibleHeight())
	l.detailsY = l.headingY + l.headingHeight + 4
	l.detailsHeight = logical(l.detailsInk.VisibleHeight())
	if details == "" {
		l.detailsY = l.headingY + l.headingHeight
		l.detailsHeight = 0
	}
	l.bodyTop = l.detailsY + l.detailsHeight + 12
	return l, nil
}

// Main-page text uses the same visible-ink spacing while retaining its existing
// content/cards and typography scale.
func setupMainHeadingRects(t *wizardTheme, title, subtitle string, width int) (themeRect, themeRect, error) {
	flags := uint32(themeDrawTextSingle | themeDrawTextNoPrefix)
	if t.Language == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	a, err := installerui.MeasureInk(title, t.TitleTextFont(), width, flags)
	if err != nil {
		return themeRect{}, themeRect{}, err
	}
	b, err := installerui.MeasureInk(subtitle, t.SmallTextFont(), width, flags)
	if err != nil {
		return themeRect{}, themeRect{}, err
	}
	y := int(t.px(112))
	ar := installerui.TextRect(0, y, width, a)
	br := installerui.TextRect(0, y+a.VisibleHeight()+int(t.px(4)), width, b)
	return themeRect(ar), themeRect(br), nil
}
