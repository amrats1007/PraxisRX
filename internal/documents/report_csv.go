package documents

import (
	"bytes"
	"encoding/csv"
	"strings"
)

// Reports retain a padded metadata/title record before their column headers,
// matching the title row in the other report formats.
func exportReportCSV(title string, headers []string, rows [][]string) ([]byte, string, error) {
	var out bytes.Buffer
	out.WriteString("\ufeff") // Excel recognizes Arabic UTF-8 reliably with a BOM.
	writer := csv.NewWriter(&out)
	writer.UseCRLF = true
	metadata := make([]string, max(1, len(headers)))
	metadata[0] = title
	all := append([][]string{metadata, headers}, rows...)
	for _, row := range all {
		cells := make([]string, len(row))
		for i, value := range row {
			trimmed := strings.TrimLeft(value, " \t\r\n")
			if strings.HasPrefix(trimmed, "=") || strings.HasPrefix(trimmed, "+") || strings.HasPrefix(trimmed, "-") || strings.HasPrefix(trimmed, "@") {
				value = "'" + value
			}
			cells[i] = value
		}
		if err := writer.Write(cells); err != nil {
			return nil, "", err
		}
	}
	writer.Flush()
	if err := writer.Error(); err != nil {
		return nil, "", err
	}
	return out.Bytes(), "text/csv; charset=utf-8", nil
}
