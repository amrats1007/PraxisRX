package documents

import (
	"context"
	"errors"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPDFWorkerValidatesWithoutServerState(t *testing.T) {
	if err := ValidateUploadedPDFContext(t.Context(), testUploadedPDF("")); err != nil {
		t.Fatal(err)
	}
	err := ValidateUploadedPDFContext(t.Context(), testUploadedPDF("/OpenAction 5 0 R", "<< /S /JavaScript /JS (private clinical text) >>"))
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "pdf_active_content" {
		t.Fatalf("active PDF was not rejected by isolated worker: %v", err)
	}
}

func TestPDFWorkerHonorsCallerCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	err := ValidateUploadedPDFContext(ctx, testUploadedPDF(""))
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("canceled upload continued parsing: %v", err)
	}
}
