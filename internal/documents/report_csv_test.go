package documents

import (
	"encoding/csv"
	"strings"
	"testing"
)

func TestReportCSVRetainsMetadataAndPreventsSpreadsheetFormulas(t *testing.T) {
	b, media, err := exportReportCSV("snapshot seq=12; Africa/Cairo", []string{"Patient", "EGP"}, [][]string{{"  =1+1", "12.00"}, {"أحمد", "0.00"}})
	if err != nil || media != "text/csv; charset=utf-8" {
		t.Fatal(media, err)
	}
	rows, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(string(b), "\ufeff"))).ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 4 || rows[0][0] != "snapshot seq=12; Africa/Cairo" || rows[1][1] != "EGP" || rows[2][0] != "'  =1+1" || rows[3][0] != "أحمد" {
		t.Fatal(rows)
	}
}
