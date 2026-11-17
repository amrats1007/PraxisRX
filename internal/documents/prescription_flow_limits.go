package documents

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

const (
	maxPrescriptionFlowPages = 100
	maxPrescriptionFlowRunes = 50000
	maxPrescriptionFlowScene = 32 << 20
)

type flowBudget struct {
	runes      int
	sceneBytes int
}

func (b *flowBudget) addText(text string) error {
	b.runes += utf8.RuneCountInString(text)
	if b.runes > maxPrescriptionFlowRunes {
		return fmt.Errorf("prescription flow text limit exceeded")
	}
	return nil
}

func (b *flowBudget) addLine(line drawnLine) error {
	// Include both serializers, translated PDF path copies, escaped/searchable
	// text, and per-line markup. Static copies are charged again on every sheet.
	b.sceneBytes += len(line.SVGPath) + len(line.SVGMarkup) + 2*len(line.PDFPath) + 12*len(line.Text) + 256
	if b.sceneBytes > maxPrescriptionFlowScene {
		return fmt.Errorf("prescription flow scene limit exceeded")
	}
	return nil
}

func flowFieldText(field Field, values map[string]string) string {
	if field.Key != "" {
		value := values[field.Key]
		if label := strings.TrimSpace(field.Label); label != "" && strings.TrimSpace(value) != "" {
			return label + " " + value
		}
		return value
	}
	return field.Text
}

func prescriptionFlowBottom(l Layout, values map[string]string) (float64, error) {
	flow := l.prescriptionFlow()
	bottom, right := l.HeightMm-l.Margins.Bottom, l.WidthMm-l.Margins.Right
	for _, field := range l.Fields {
		if !field.Visible || field.Key == "medicines" || field.Key == "instructions" || (field.Key == "tests" && l.testsStyle() != nil) || strings.TrimSpace(flowFieldText(field, values)) == "" || field.X >= right || field.X+field.Width <= flow.StartX {
			continue
		}
		if field.Y <= flow.StartY && field.Y+field.Height > flow.StartY {
			return 0, fmt.Errorf("static field crosses prescription flow origin")
		}
		if field.Y > flow.StartY {
			bottom = min(bottom, field.Y-2)
		}
	}
	return bottom, nil
}

func validateFlowTypography(l Layout, bottom float64) error {
	flow := l.prescriptionFlow()
	width := l.WidthMm - l.Margins.Right - flow.StartX
	for _, field := range l.Fields {
		if !field.Visible || (field.Key != "medicines" && field.Key != "instructions" && !(field.Key == "tests" && l.testsStyle() != nil)) {
			continue
		}
		field.X, field.Y, field.Width, field.Height = flow.StartX, flow.StartY, width, bottom-flow.StartY
		if field.Key == "medicines" {
			field.Width = (width - float64(flow.MedicinesPerRow-1)*prescriptionColumnGap) / float64(flow.MedicinesPerRow)
		} else if field.Key == "tests" {
			columns := l.testsStyle().columns()
			field.Width = (width - float64(columns-1)*prescriptionColumnGap) / float64(columns)
		}
		if field.Height <= 0 {
			return fmt.Errorf("prescription flow cannot fit a line")
		}
		// Check both primary Latin metrics and Arabic fallback metrics without
		// requiring clinical input to validate an initially empty preview.
		for _, probe := range []string{"M", "م"} {
			if _, err := shapeField(field, probe, l.HeightMm); err != nil {
				return fmt.Errorf("invalid prescription flow printable area: %w", err)
			}
		}
	}
	return nil
}
