package documents

import (
	"bytes"
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
	"net/url"
	"time"
)

var pdfValidationSlot = make(chan struct{}, 1)

// ValidateUploadedPDF validates actual parsed PDF structure and rejects active
// document features. It neither executes content nor claims malware detection.
// Stateless configuration prevents profile/config writes, downloads and PHI logs.
func ValidateUploadedPDF(data []byte) (err error) {
	if len(data) < 8 || len(data) > 50<<20 {
		return core.E("invalid_pdf", 400)
	}
	select {
	case pdfValidationSlot <- struct{}{}:
		defer func() { <-pdfValidationSlot }()
	default:
		return core.E("pdf_validation_busy", 503)
	}
	defer func() {
		if recover() != nil {
			err = core.E("invalid_pdf", 400)
		}
	}()
	c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conf := model.NewStatelessConfiguration()
	conf.ValidationMode = model.ValidationStrict
	conf.Offline = true
	conf.ValidateLinks = false
	conf.Optimize = false
	conf.DecodeAllStreams = false
	conf.Cmd = model.VALIDATE
	conf.Limits = model.ResourceLimits{MaxInputBytes: 50 << 20, MaxObjectBytes: 1 << 20, MaxStreamBytes: 8 << 20, MaxDecodeBytes: 64 << 10, MaxImagePixels: 16_000_000, MaxImageBytes: 64 << 20, MaxObjectCount: 4096, MaxObjectStreamCount: 256, MaxObjectStreamFirst: 64 << 10, MaxXRefEntries: 4096, MaxRecursionDepth: 64}
	ctx, e := api.ReadAndValidate(c, bytes.NewReader(data), conf)
	if e != nil || ctx == nil || ctx.Encrypt != nil || ctx.PageCount < 1 || ctx.PageCount > 500 || len(ctx.Table) > 4096 {
		return core.E("invalid_or_unsupported_pdf", 400)
	}
	seen := map[int]bool{}
	nodes := 0
	decoded := 0
	var inspect func(types.Object, int) error
	inspect = func(obj types.Object, depth int) error {
		nodes++
		if nodes > 20000 || depth > 64 || c.Err() != nil {
			return core.E("pdf_resource_limit", 400)
		}
		switch v := obj.(type) {
		case types.IndirectRef:
			n := int(v.ObjectNumber)
			if seen[n] {
				return nil
			}
			seen[n] = true
			o, e := ctx.Dereference(v)
			if e != nil {
				return core.E("invalid_pdf", 400)
			}
			return inspect(o, depth+1)
		case *types.LazyObjectStreamObject:
			o, e := v.DecodedObject(c)
			if e != nil {
				return core.E("invalid_pdf", 400)
			}
			return inspect(o, depth+1)
		case types.Dict:
			for key, value := range v {
				name, e := types.DecodeName(key)
				if e != nil {
					return core.E("invalid_pdf", 400)
				}
				switch name {
				case "AA", "OpenAction", "JS", "JavaScript", "EmbeddedFiles", "XFA", "RichMediaContent", "RichMediaSettings":
					return core.E("pdf_active_content", 400)
				}
				if name == "S" || name == "Type" || name == "Subtype" {
					resolved, e := ctx.Dereference(value)
					if e != nil {
						return core.E("invalid_pdf", 400)
					}
					if n, ok := resolved.(types.Name); ok {
						text, e := types.DecodeName(string(n))
						if e != nil {
							return core.E("invalid_pdf", 400)
						}
						switch text {
						case "URI":
							uri, e := ctx.DereferenceText(v["URI"])
							if e != nil {
								return core.E("invalid_pdf", 400)
							}
							u, e := url.Parse(uri)
							if e != nil || u.User != nil || (u.Scheme != "http" && u.Scheme != "https" && u.Scheme != "mailto") {
								return core.E("pdf_active_content", 400)
							}
						case "JavaScript", "Launch", "SubmitForm", "ImportData", "GoToR", "Rendition", "EmbeddedFile", "RichMedia", "Screen", "Movie", "Sound", "FileAttachment":
							return core.E("pdf_active_content", 400)
						}
					}
				}
				if e := inspect(value, depth+1); e != nil {
					return e
				}
			}
		case types.Array:
			for _, entry := range v {
				if e := inspect(entry, depth+1); e != nil {
					return e
				}
			}
		case types.StreamDict:
			if e := inspect(v.Dict, depth+1); e != nil {
				return e
			}
			if v.Image() {
				width, height := v.IntEntry("Width"), v.IntEntry("Height")
				if width == nil || height == nil || *width < 1 || *height < 1 || int64(*width) > 16000000/int64(*height) {
					return core.E("pdf_image_limit", 400)
				}
				return nil // Structural image validation; no raster/AV interpretation.
			}
			if e := v.DecodeWithLimit(8 << 20); e != nil {
				return core.E("pdf_stream_limit", 400)
			}
			decoded += len(v.Content)
			if decoded > 64<<20 {
				return core.E("pdf_stream_limit", 400)
			}
		}
		return nil
	}
	for n, entry := range ctx.Table {
		if entry == nil || entry.Free || seen[n] {
			continue
		}
		seen[n] = true
		if e = inspect(entry.Object, 0); e != nil {
			return e
		}
	}
	return nil
}
