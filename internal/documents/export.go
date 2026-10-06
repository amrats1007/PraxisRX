package documents

import (
	"archive/zip"
	"bytes"
	"fmt"
	"github.com/xuri/excelize/v2"
	"html"
	"strings"
	"unicode"
)

func Export(format, title string, headers []string, rows [][]string) ([]byte, string, error) {
	switch format {
	case "xlsx":
		f := excelize.NewFile()
		defer f.Close()
		sheet := "Report"
		f.SetSheetName("Sheet1", sheet)
		rtl := true
		f.SetSheetView(sheet, 0, &excelize.ViewOptions{RightToLeft: &rtl})
		style, err := f.NewStyle(&excelize.Style{Font: &excelize.Font{Family: "Amiri", Size: 11}, Alignment: &excelize.Alignment{ReadingOrder: 2, WrapText: true}})
		if err != nil {
			return nil, "", err
		}
		all := append([][]string{{title}, headers}, rows...)
		for i, row := range all {
			vals := make([]interface{}, len(row))
			for j, v := range row {
				vals[j] = v
			}
			cell, _ := excelize.CoordinatesToCellName(1, i+1)
			if err = f.SetSheetRow(sheet, cell, &vals); err != nil {
				return nil, "", err
			}
		}
		end, _ := excelize.CoordinatesToCellName(max(1, len(headers)), len(all))
		f.SetCellStyle(sheet, "A1", end, style)
		if len(headers) > 0 {
			col, _ := excelize.ColumnNumberToName(len(headers))
			f.SetColWidth(sheet, "A", col, 25)
			if len(headers) > 1 {
				if err = f.MergeCell(sheet, "A1", col+"1"); err != nil {
					return nil, "", err
				}
			}
		}
		b, err := f.WriteToBuffer()
		if err != nil {
			return nil, "", err
		}
		return b.Bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", nil
	case "docx":
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		parts := map[string]string{"[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`, "_rels/.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`, "word/_rels/document.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`, "word/styles.xml": `<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>`}
		var doc strings.Builder
		doc.WriteString(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>`)
		doc.WriteString(docParagraph(title, true))
		doc.WriteString(`<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single"/><w:left w:val="single"/><w:bottom w:val="single"/><w:right w:val="single"/><w:insideH w:val="single"/><w:insideV w:val="single"/></w:tblBorders></w:tblPr>`)
		for i, row := range append([][]string{headers}, rows...) {
			doc.WriteString("<w:tr>")
			if i == 0 {
				doc.WriteString("<w:trPr><w:tblHeader/></w:trPr>")
			}
			for _, cell := range row {
				doc.WriteString("<w:tc><w:tcPr><w:tcW w:w=\"2400\" w:type=\"dxa\"/></w:tcPr>")
				doc.WriteString(docParagraph(cell, false))
				doc.WriteString("</w:tc>")
			}
			doc.WriteString("</w:tr>")
		}
		doc.WriteString(`</w:tbl><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850"/></w:sectPr></w:body></w:document>`)
		parts["word/document.xml"] = doc.String()
		for name, text := range parts {
			w, err := z.Create(name)
			if err != nil {
				return nil, "", err
			}
			if _, err = w.Write([]byte(text)); err != nil {
				return nil, "", err
			}
		}
		if err := z.Close(); err != nil {
			return nil, "", err
		}
		return b.Bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", nil
	case "pdf":
		var pages [][]drawnLine
		var current []drawnLine
		y := 8.0
		add := func(text string, size float64) error {
			f := Field{ID: "report", X: 8, Y: y, Width: 132, Height: 190 - y, Font: "Amiri", FontSize: size, Alignment: "right", RTL: true, Visible: true}
			ls, err := shapeField(f, text)
			if err != nil {
				return err
			}
			current = append(current, ls...)
			if len(ls) > 0 {
				y = ls[len(ls)-1].Y + size/ptPerMM + 2
			}
			return nil
		}
		if err := add(title, 16); err != nil {
			return nil, "", err
		}
		if err := add(strings.Join(headers, "  |  "), 10); err != nil {
			return nil, "", err
		}
		for _, row := range rows {
			if y > 170 {
				pages = append(pages, current)
				current = nil
				y = 8
				if err := add(title+" (continued)", 12); err != nil {
					return nil, "", err
				}
			}
			text := strings.Join(row, "  |  ")
			if err := add(text, 10); err != nil {
				// A wrapped row must move as a unit, rather than lose its final lines.
				pages = append(pages, current)
				current = nil
				y = 8
				if err = add(title+" (continued)", 12); err != nil {
					return nil, "", err
				}
				if err = add(strings.Join(headers, "  |  "), 10); err != nil {
					return nil, "", err
				}
				if err = add(text, 10); err != nil {
					return nil, "", fmt.Errorf("report row cannot fit on an A5 page: %w", err)
				}
			}
		}
		pages = append(pages, current)
		pdf, err := makePDF(pages)
		return pdf, "application/pdf", err
	}
	return nil, "", fmt.Errorf("unsupported export format")
}
func docParagraph(text string, heading bool) string {
	style := ""
	if heading {
		style = `<w:pStyle w:val="Heading1"/>`
	}
	var out strings.Builder
	out.WriteString("<w:p><w:pPr>" + style + "<w:bidi/></w:pPr>") // Preserve logical runs; Office applies Unicode bidi and Arabic shaping.
	for _, line := range strings.Split(text, "\n") {
		var run strings.Builder
		rtl := false
		flush := func() {
			if run.Len() == 0 {
				return
			}
			direction := "0"
			if rtl {
				direction = "1"
			}
			fmt.Fprintf(&out, `<w:r><w:rPr><w:rFonts w:ascii="Noto Sans" w:hAnsi="Noto Sans" w:cs="Amiri"/><w:rtl w:val="%s"/><w:lang w:val="en-US" w:bidi="ar-EG"/></w:rPr><w:t xml:space="preserve">%s</w:t></w:r>`, direction, html.EscapeString(run.String()))
			run.Reset()
		}
		for _, r := range line {
			if r < 32 && r != '\t' {
				continue
			}
			next := rtl
			if unicode.IsLetter(r) || unicode.IsNumber(r) {
				next = unicode.In(r, unicode.Arabic)
			}
			if next != rtl {
				flush()
				rtl = next
			}
			run.WriteRune(r)
		}
		flush()
		out.WriteString("<w:r><w:br/></w:r>")
	}
	out.WriteString("</w:p>")
	return out.String()
}
