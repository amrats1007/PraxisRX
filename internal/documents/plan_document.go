package documents

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/core"
)

const (
	planCellPadding = 1.2
	planRuleSpace   = 3.0
)

// planFlow is the page cursor a formatted treatment plan is drawn with.
type planFlow struct {
	y, top, bottom float64
	paperHeight    float64
	newPage        func() error
	add            func(drawnLine) error // a line at its final position
	place          func(drawnLine, float64)
	shape          func(Field, string, float64, float64) ([]drawnLine, error)
}

func planParagraphField(base Field, block core.PlanBlock) (Field, string) {
	var text strings.Builder
	base.RTL = block.RTL
	base.textFormats = nil
	if block.Align != "" {
		base.Alignment = block.Align
	} else if block.RTL {
		base.Alignment = "right"
	} else {
		base.Alignment = "left"
	}
	offset := 0
	for _, run := range block.Runs {
		value := strings.ReplaceAll(normalizedPrintText(run.Text), "\t", "    ")
		end := offset + utf8.RuneCountInString(value)
		format := core.PrescriptionTextFormat{Bold: run.Bold, Italic: run.Italic, Underline: run.Underline, FontSize: run.FontSize}
		if format != (core.PrescriptionTextFormat{}) && end > offset {
			base.textFormats = append(base.textFormats, prescriptionTextRange{offset, end, format})
		}
		text.WriteString(value)
		offset = end
	}
	return base, text.String()
}

// planLines shapes consecutive paragraphs into one column starting at zero.
func (p *planFlow) planLines(base Field, blocks []core.PlanBlock, x, width float64) ([]drawnLine, float64, error) {
	var out []drawnLine
	y := 0.0
	for _, block := range blocks {
		field, text := planParagraphField(base, block)
		if strings.TrimSpace(text) == "" {
			y += base.FontSize*.45 + base.LineSpacing
			continue
		}
		left, available := x, width
		if indent := min(block.Indent, width/2); indent > 0 {
			available -= indent
			if !block.RTL {
				left += indent
			}
		}
		lines, err := p.shape(field, text, left, available)
		if err != nil {
			return nil, 0, err
		}
		for _, line := range lines {
			out = append(out, translateFlowLine(line, y))
		}
		if len(lines) > 0 {
			y += lines[len(lines)-1].Bottom + base.LineSpacing
		}
	}
	return out, y, nil
}

func (p *planFlow) draw(base Field, document *core.PlanDocument, x, width float64) error {
	for _, block := range document.Blocks {
		var err error
		switch block.Type {
		case "rule":
			if p.y+planRuleSpace > p.bottom {
				err = p.newPage()
			}
			if err == nil {
				err = p.add(flowSeparator(x, p.y+planRuleSpace/2, width, "solid", p.paperHeight))
				p.y += planRuleSpace
			}
		case "table":
			err = p.table(base, block, x, width)
		default:
			err = p.paragraph(base, block, x, width)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (p *planFlow) paragraph(base Field, block core.PlanBlock, x, width float64) error {
	lines, height, err := p.planLines(base, []core.PlanBlock{block}, x, width)
	if err != nil {
		return err
	}
	origin := 0.0
	for _, line := range lines {
		if line.Bottom-line.Top > p.bottom-p.top+.0001 {
			return fmt.Errorf("treatment plan line cannot fit the page")
		}
		if p.y+line.Bottom-origin > p.bottom+.0001 {
			if err := p.newPage(); err != nil {
				return err
			}
			origin = line.Top
		}
		p.place(line, p.y-origin)
	}
	p.y += height - origin
	return nil
}

func (p *planFlow) table(base Field, table core.PlanBlock, x, width float64) error {
	total := 0.0
	for _, value := range table.Widths {
		total += value
	}
	for _, row := range table.Rows {
		type column struct {
			x, width float64
			lines    []drawnLine
		}
		var columns []column
		height, index, before := base.FontSize*.45, 0, 0.0
		for _, cell := range row {
			cellWidth := 0.0
			for range max(1, cell.Span) {
				cellWidth += table.Widths[index] / total * width
				index++
			}
			left := x + before
			if table.RTL {
				left = x + width - before - cellWidth
			}
			before += cellWidth
			lines, used, err := p.planLines(base, cell.Blocks, left+planCellPadding, cellWidth-2*planCellPadding)
			if err != nil {
				return err
			}
			columns = append(columns, column{left, cellWidth, lines})
			height = max(height, used)
		}
		// A row moves as a unit; one taller than a page continues on the next.
		outer := height + 2*planCellPadding
		if p.y+outer > p.bottom+.0001 && p.y > p.top {
			if err := p.newPage(); err != nil {
				return err
			}
		}
		for origin := 0.0; ; {
			available := p.bottom - p.y - 2*planCellPadding
			cut := height
			for _, column := range columns {
				for _, line := range column.lines {
					if line.Top >= origin-.0001 && line.Bottom-origin > available+.0001 {
						cut = min(cut, line.Top)
					}
				}
			}
			if cut <= origin {
				return fmt.Errorf("treatment plan table line cannot fit the page")
			}
			last := cut >= height
			used := 0.0
			if last {
				used = min(height-origin, available)
			}
			for _, column := range columns {
				for _, line := range column.lines {
					if line.Top >= origin-.0001 && (last || line.Top < cut-.0001) {
						p.place(line, p.y+planCellPadding-origin)
						used = max(used, line.Bottom-origin)
					}
				}
			}
			used += 2 * planCellPadding
			if table.Borders {
				for _, column := range columns {
					for _, edge := range []drawnLine{
						flowSeparator(column.x, p.y, column.width, "solid", p.paperHeight),
						flowSeparator(column.x, p.y+used, column.width, "solid", p.paperHeight),
						flowVertical(column.x, p.y, used, p.paperHeight),
						flowVertical(column.x+column.width, p.y, used, p.paperHeight),
					} {
						if err := p.add(edge); err != nil {
							return err
						}
					}
				}
			}
			p.y += used
			if last {
				break
			}
			if err := p.newPage(); err != nil {
				return err
			}
			origin = cut
		}
	}
	return nil
}

func flowVertical(x, y, height, paperHeight float64) drawnLine {
	return drawnLine{Stroke: true, Top: y, Bottom: y + height, SVGPath: fmt.Sprintf("M%g %g L%g %g", x, y, x, y+height), PDFPath: fmt.Sprintf("q 0 G %.4f w [] 0 d %.4f %.4f m %.4f %.4f l S Q\n", .2*ptPerMM, x*ptPerMM, (paperHeight-y)*ptPerMM, x*ptPerMM, (paperHeight-y-height)*ptPerMM)}
}
