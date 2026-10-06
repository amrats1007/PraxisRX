package documents

import (
	"bytes"
	"compress/zlib"
	"context"
	"fmt"
	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"strings"
	"testing"
)

func testUploadedPDF(catalog string, extra ...string) []byte {
	objects := []string{"<< /Type /Catalog /Pages 2 0 R " + catalog + " >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 419.53 595.28] /Resources << >> /Contents 4 0 R >>", "<< /Length 0 >>\nstream\n\nendstream"}
	objects = append(objects, extra...)
	var b bytes.Buffer
	b.WriteString("%PDF-1.7\n")
	offsets := []int{0}
	for i, obj := range objects {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+1, obj)
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(offsets))
	for _, offset := range offsets[1:] {
		fmt.Fprintf(&b, "%010d 00000 n \n", offset)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF", len(offsets), xref)
	return b.Bytes()
}

func TestUploadedPDFRequiresActualStructureAndRejectsActiveContent(t *testing.T) {
	l := DefaultLayout()
	pdf, _, err := Render(l, map[string]string{"patientName": "أحمد / Ahmed"})
	if err != nil {
		t.Fatal(err)
	}
	if err = ValidateUploadedPDF(pdf); err != nil {
		t.Fatalf("genuine bilingual document rejected: %v", err)
	}
	if err = ValidateUploadedPDF(testUploadedPDF("")); err != nil {
		t.Fatalf("real minimal PDF rejected: %v", err)
	}
	for _, bad := range [][]byte{[]byte("%PDF-1.7\nnot a PDF\n%%EOF"), pdf[:len(pdf)/2], testUploadedPDF("/Ope#6eAction 5 0 R", "<< /S /Ja#76aScript /JS (app.alert) >>"), testUploadedPDF("/Names << /EmbeddedFiles << /Names [(payload) 5 0 R] >> >>", "<< /Type /Filespec /F (file.exe) >>")} {
		if ValidateUploadedPDF(bad) == nil {
			t.Fatal("fake, truncated or active PDF accepted")
		}
	}
}

func TestUploadedPDFRejectsDecompressionBombAndEncryptedInput(t *testing.T) {
	var compressed bytes.Buffer
	w := zlib.NewWriter(&compressed)
	w.Write([]byte(strings.Repeat("padding ", 100000)))
	w.Close()
	stream := fmt.Sprintf("<< /Length %d /Filter /FlateDecode >>\nstream\n%s\nendstream", compressed.Len(), compressed.Bytes())
	if ValidateUploadedPDF(testUploadedPDF("/Metadata 5 0 R", stream)) == nil {
		t.Fatal("expanded stream bomb accepted")
	}
	conf := model.NewStatelessConfiguration()
	conf.OwnerPW = "owner proof"
	conf.UserPW = ""
	conf.Offline = true
	var encrypted bytes.Buffer
	if err := api.Encrypt(context.Background(), bytes.NewReader(testUploadedPDF("")), &encrypted, conf); err != nil {
		t.Fatal(err)
	}
	if ValidateUploadedPDF(encrypted.Bytes()) == nil {
		t.Fatal("encrypted PDF with empty reader password accepted")
	}
}

func TestUploadedPDFRejectsExecutableLinkSchemes(t *testing.T) {
	for _, uri := range []string{"javascript:app.alert(1)", "file:///C:/secret", "data:text/html,script", "https://user:password@example.org"} {
		if ValidateUploadedPDF(testUploadedPDF("", "<< /S /URI /URI ("+strings.ReplaceAll(strings.ReplaceAll(uri, "(", "\\("), ")", "\\)")+") >>")) == nil {
			t.Fatalf("unsafe URI accepted: %s", uri)
		}
	}
	if err := ValidateUploadedPDF(testUploadedPDF("", "<< /S /URI /URI (https://example.org/lab) >>")); err != nil {
		t.Fatalf("ordinary HTTPS link rejected: %v", err)
	}
}

func TestPDFValidatorHasBoundedConcurrencyAndNoReflectedContent(t *testing.T) {
	pdfValidationSlot <- struct{}{}
	err := ValidateUploadedPDF(testUploadedPDF(""))
	<-pdfValidationSlot
	if err == nil || err.Error() != "pdf_validation_busy" {
		t.Fatal("concurrent parser was not rejected safely")
	}
	err = ValidateUploadedPDF([]byte("%PDF-1.7 private clinical text %%EOF"))
	if err == nil || strings.Contains(err.Error(), "private clinical text") {
		t.Fatal("content reflected in parser failure")
	}
}
