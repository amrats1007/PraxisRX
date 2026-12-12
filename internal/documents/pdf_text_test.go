package documents

import (
	"bytes"
	"compress/zlib"
	"io"
	"regexp"
)

var pdfStream = regexp.MustCompile(`(?s)/Filter /FlateDecode[^>]*>>\s*stream\r?\n(.*?)\r?\nendstream`)

// pdfContent returns the PDF bytes followed by every Flate stream inflated, so
// tests can look for drawing operators and ActualText in compressed output.
func pdfContent(pdf []byte) []byte {
	out := append([]byte{}, pdf...)
	for _, m := range pdfStream.FindAllSubmatch(pdf, -1) {
		r, err := zlib.NewReader(bytes.NewReader(m[1]))
		if err != nil {
			continue
		}
		plain, err := io.ReadAll(r)
		if err == nil {
			out = append(append(out, '\n'), plain...)
		}
	}
	return out
}
