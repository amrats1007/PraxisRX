package core

import (
	"encoding/json"
	"fmt"
	"io"
	"math"
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxPlanDocumentBytes bounds the stored formatting of one treatment plan.
const MaxPlanDocumentBytes = 200000

// PlanDocument is the formatted form of a treatment plan. It is stored as a
// JSON string beside the plan's plain text, which stays the searchable,
// fallback representation of exactly the same words.
type PlanDocument struct {
	Blocks []PlanBlock `json:"blocks"`
}

// PlanBlock is a paragraph, a horizontal rule or a table.
type PlanBlock struct {
	Type   string    `json:"type"`
	Align  string    `json:"align,omitempty"`
	RTL    bool      `json:"rtl,omitempty"`
	Indent float64   `json:"indent,omitempty"` // millimetres, from the reading side
	Runs   []PlanRun `json:"runs,omitempty"`
	// Table properties. Widths are relative column widths.
	Borders bool         `json:"borders,omitempty"`
	Widths  []float64    `json:"widths,omitempty"`
	Rows    [][]PlanCell `json:"rows,omitempty"`
}

type PlanCell struct {
	Span   int         `json:"span,omitempty"`
	Blocks []PlanBlock `json:"blocks"`
}

type PlanRun struct {
	Text      string  `json:"text"`
	Bold      bool    `json:"bold,omitempty"`
	Italic    bool    `json:"italic,omitempty"`
	Underline bool    `json:"underline,omitempty"`
	FontSize  float64 `json:"fontSize,omitempty"`
}

// ParsePlanDocument decodes stored formatting and requires it to carry the
// same words as the plan text, so a printed plan never differs from the text
// shown elsewhere.
func ParsePlanDocument(raw, text string) (*PlanDocument, error) {
	if raw == "" {
		return nil, nil
	}
	invalid := fmt.Errorf("invalid treatment plan document")
	if len(raw) > MaxPlanDocumentBytes {
		return nil, invalid
	}
	var document PlanDocument
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&document) != nil || decoder.Decode(new(any)) != io.EOF {
		return nil, invalid
	}
	var words strings.Builder
	if len(document.Blocks) > 2000 || !validPlanBlocks(document.Blocks, &words, false) || planWords(words.String()) != planWords(text) {
		return nil, invalid
	}
	return &document, nil
}

func validPlanBlocks(blocks []PlanBlock, words *strings.Builder, nested bool) bool {
	for _, block := range blocks {
		switch block.Type {
		case "paragraph":
			switch block.Align {
			case "", "left", "right", "center":
			default:
				return false
			}
			if math.IsNaN(block.Indent) || block.Indent < 0 || block.Indent > 60 || len(block.Rows) > 0 {
				return false
			}
			for _, run := range block.Runs {
				if !utf8.ValidString(run.Text) || (run.FontSize != 0 && (run.FontSize < 6 || run.FontSize > 40)) {
					return false
				}
				words.WriteString(run.Text)
			}
		case "rule":
			if nested {
				return false
			}
		case "table":
			if nested || len(block.Widths) == 0 || len(block.Widths) > 20 || len(block.Rows) == 0 || len(block.Rows) > 500 {
				return false
			}
			for _, width := range block.Widths {
				if math.IsNaN(width) || width <= 0 || width > 100000 {
					return false
				}
			}
			for _, row := range block.Rows {
				columns := 0
				for _, cell := range row {
					if cell.Span < 0 || cell.Span > len(block.Widths) || !validPlanBlocks(cell.Blocks, words, true) {
						return false
					}
					columns += max(1, cell.Span)
				}
				if columns == 0 || columns > len(block.Widths) {
					return false
				}
			}
		default:
			return false
		}
	}
	return true
}

func planWords(text string) string {
	return strings.Map(func(r rune) rune {
		// The browser's whitespace class also includes the byte order mark.
		if unicode.IsSpace(r) || r == 0xFEFF {
			return -1
		}
		return r
	}, text)
}
