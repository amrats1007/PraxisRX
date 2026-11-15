package documents

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

const pdfWorkerArgument = "--internal-validate-pdf-v1"

// This reserved entry point runs before any clinic configuration, database,
// vault or listener is opened, including in integration-test executables.
func init() {
	if len(os.Args) == 2 && os.Args[1] == pdfWorkerArgument {
		os.Exit(RunPDFValidationWorker(os.Stdin, os.Stdout))
	}
}

// RunPDFValidationWorker accepts only bounded stdin bytes and emits one fixed
// protocol code. No input, filesystem paths, errors or document text are logged.
func RunPDFValidationWorker(input io.Reader, output io.Writer) int {
	data, err := io.ReadAll(io.LimitReader(input, (50<<20)+1))
	code := "invalid_pdf"
	if err == nil {
		err = validateUploadedPDFInProcess(data)
		if err == nil {
			code = "ok"
		} else {
			var domain *core.Error
			if errors.As(err, &domain) && pdfWorkerCodes[domain.Code] {
				code = domain.Code
			}
		}
	}
	if json.NewEncoder(output).Encode(struct {
		Code string `json:"code"`
	}{code}) != nil {
		return 1
	}
	return 0
}

var pdfWorkerCodes = map[string]bool{
	"invalid_pdf": true, "invalid_or_unsupported_pdf": true,
	"pdf_resource_limit": true, "pdf_active_content": true,
	"pdf_image_limit": true, "pdf_stream_limit": true,
}

func ValidateUploadedPDF(data []byte) error {
	return ValidateUploadedPDFContext(context.Background(), data)
}

// ValidateUploadedPDFContext bounds admission and wall time independently of
// parser cancellation support. PDF bytes remain in anonymous pipes, not files.
func ValidateUploadedPDFContext(parent context.Context, data []byte) error {
	if err := parent.Err(); err != nil {
		return err
	}
	if len(data) < 8 || len(data) > 50<<20 {
		return core.E("invalid_pdf", 400)
	}
	select {
	case pdfValidationSlot <- struct{}{}:
		defer func() { <-pdfValidationSlot }()
	default:
		return core.E("pdf_validation_busy", 503)
	}
	ctx, cancel := context.WithTimeout(parent, 8*time.Second)
	defer cancel()
	executable, err := os.Executable()
	if err != nil {
		return core.E("pdf_validation_unavailable", 503)
	}
	cmd := exec.CommandContext(ctx, executable, pdfWorkerArgument)
	cmd.WaitDelay = time.Second
	// Retain required Windows loader environment, remove a caller's Go tuning.
	for _, entry := range os.Environ() {
		name, _, _ := strings.Cut(entry, "=")
		if !strings.EqualFold(name, "GOMEMLIMIT") && !strings.EqualFold(name, "GOMAXPROCS") {
			cmd.Env = append(cmd.Env, entry)
		}
	}
	cmd.Env = append(cmd.Env, "GOMEMLIMIT=384MiB", "GOMAXPROCS=1")
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return core.E("pdf_validation_unavailable", 503)
	}
	defer stdin.Close()
	var result limitedPDFOutput
	cmd.Stdout = &result
	cmd.Stderr = io.Discard
	configurePDFWorker(cmd)
	if err = cmd.Start(); err != nil {
		return core.E("pdf_validation_unavailable", 503)
	}
	release, err := containPDFWorker(cmd.Process)
	if err != nil {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return core.E("pdf_validation_unavailable", 503)
	}
	defer release()
	// The child blocks on stdin until OS resource limits have been attached.
	_, writeErr := io.Copy(stdin, bytes.NewReader(data))
	_ = stdin.Close()
	err = cmd.Wait()
	if parent.Err() != nil {
		return parent.Err()
	}
	if ctx.Err() != nil {
		return core.E("pdf_validation_timeout", 422)
	}
	if err != nil || writeErr != nil {
		return core.E("pdf_resource_limit", 422)
	}
	var response struct {
		Code string `json:"code"`
	}
	decoder := json.NewDecoder(bytes.NewReader(result.Bytes()))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&response) != nil || decoder.Decode(new(any)) != io.EOF {
		return core.E("pdf_validation_unavailable", 503)
	}
	if response.Code == "ok" {
		return nil
	}
	if pdfWorkerCodes[response.Code] {
		return core.E(response.Code, 400)
	}
	return core.E("pdf_validation_unavailable", 503)
}

type limitedPDFOutput struct{ bytes.Buffer }

func (b *limitedPDFOutput) Write(p []byte) (int, error) {
	if b.Len()+len(p) > 256 {
		return 0, errors.New("worker_protocol_limit")
	}
	return b.Buffer.Write(p)
}
