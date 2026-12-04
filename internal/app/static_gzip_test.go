package app

import (
	"bytes"
	"compress/gzip"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func TestStaticGzipServesCompressedHashedAssets(t *testing.T) {
	script := strings.Repeat("console.log('praxis');\n", 400)
	assets := fstest.MapFS{"assets/app.js": {Data: []byte(script)}, "assets/font.woff2": {Data: []byte("binary")}}
	var g staticGzip
	scriptInfo, err := fs.Stat(assets, "assets/app.js")
	if err != nil {
		t.Fatal(err)
	}

	request := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	request.Header.Set("Accept-Encoding", "br, gzip;q=0.8")
	response := httptest.NewRecorder()
	if !g.serve(response, request, assets, "assets/app.js", scriptInfo) {
		t.Fatal("compressible asset was not compressed")
	}
	if response.Header().Get("Content-Encoding") != "gzip" || !strings.Contains(response.Header().Get("Vary"), "Accept-Encoding") || !strings.HasPrefix(response.Header().Get("Content-Type"), "text/javascript") {
		t.Fatalf("headers %v", response.Header())
	}
	reader, err := gzip.NewReader(bytes.NewReader(response.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	plain, _ := io.ReadAll(reader)
	if string(plain) != script || response.Body.Len() >= len(script) {
		t.Fatalf("round trip mismatch or no saving: %d bytes", response.Body.Len())
	}

	for name, setup := range map[string]func(*http.Request){
		"no gzip accepted": func(r *http.Request) {},
		"gzip refused":     func(r *http.Request) { r.Header.Set("Accept-Encoding", "gzip;q=0") },
		"range request":    func(r *http.Request) { r.Header.Set("Accept-Encoding", "gzip"); r.Header.Set("Range", "bytes=0-9") },
	} {
		r := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
		setup(r)
		if g.serve(httptest.NewRecorder(), r, assets, "assets/app.js", scriptInfo) {
			t.Fatalf("%s: served compressed", name)
		}
	}
	font := httptest.NewRequest(http.MethodGet, "/assets/font.woff2", nil)
	font.Header.Set("Accept-Encoding", "gzip")
	if g.serve(httptest.NewRecorder(), font, assets, "assets/font.woff2", nil) {
		t.Fatal("already-compressed font was recompressed")
	}
}

func TestStaticServesBuildGzipSidecarsAndIdentityVariants(t *testing.T) {
	// Exercise the media type Go can pick up from the Windows registry.
	originalType := mime.TypeByExtension(".js")
	if err := mime.AddExtensionType(".js", "application/javascript"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := mime.AddExtensionType(".js", originalType); err != nil {
			t.Error(err)
		}
	})

	body := strings.Repeat("PraxisRX audited asset content\n", 90)
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	writer.Comment = "build output"
	if _, err := writer.Write([]byte(body)); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	modified := time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC)
	assets := fstest.MapFS{
		"index.html":                 {Data: []byte(body)},
		"index.html.gz":              {Data: compressed.Bytes()},
		"assets/screen-729.js":       {Data: []byte(body), ModTime: modified},
		"assets/screen-729.js.gz":    {Data: compressed.Bytes()},
		"THIRD-PARTY-NOTICES.txt":    {Data: []byte(body)},
		"THIRD-PARTY-NOTICES.txt.gz": {Data: compressed.Bytes()},
	}
	a := &App{assets: assets}
	for _, tc := range []struct {
		path, contentType, cacheControl string
	}{
		{"/assets/screen-729.js", "text/javascript", "public, max-age=31536000, immutable"},
		{"/staff", "text/html", "no-cache"},
		{"/index.html", "text/html", "no-cache"},
		{"/THIRD-PARTY-NOTICES.txt", "text/plain", "no-cache"},
	} {
		t.Run(tc.path, func(t *testing.T) {
			for _, method := range []string{http.MethodGet, http.MethodHead} {
				req := httptest.NewRequest(method, tc.path, nil)
				req.Header.Set("Accept-Encoding", "br, gzip")
				got := httptest.NewRecorder()
				a.static(got, req)
				headers := got.Result().Header
				if got.Code != http.StatusOK || headers.Get("Content-Encoding") != "gzip" ||
					headers.Get("Content-Length") != strconv.Itoa(compressed.Len()) ||
					!strings.HasPrefix(headers.Get("Content-Type"), tc.contentType) ||
					headers.Get("Cache-Control") != tc.cacheControl ||
					headers.Get("Vary") != "Accept-Encoding" {
					t.Fatalf("%s status %d headers %v", method, got.Code, headers)
				}
				if method == http.MethodGet && !bytes.Equal(got.Body.Bytes(), compressed.Bytes()) {
					t.Fatal("response did not use the stored gzip representation")
				}
				if method == http.MethodHead && got.Body.Len() != 0 {
					t.Fatal("HEAD returned a response body")
				}
			}
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			req.Header.Set("Accept-Encoding", "gzip;q=0")
			got := httptest.NewRecorder()
			a.static(got, req)
			if got.Code != http.StatusOK || got.Header().Get("Content-Encoding") != "" ||
				!strings.HasPrefix(got.Header().Get("Content-Type"), tc.contentType) ||
				got.Header().Get("Vary") != "Accept-Encoding" || got.Body.String() != body {
				t.Fatalf("identity status %d headers %v", got.Code, got.Header())
			}
		})
	}
	for _, tc := range []struct {
		name, header, value string
		status              int
	}{
		{"range", "Range", "bytes=1-5", http.StatusPartialContent},
		{"modified", "If-Modified-Since", modified.Format(http.TimeFormat), http.StatusNotModified},
		{"precondition", "If-Unmodified-Since", modified.Add(-time.Hour).Format(http.TimeFormat), http.StatusPreconditionFailed},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/assets/screen-729.js", nil)
			req.Header.Set("Accept-Encoding", "gzip")
			req.Header.Set(tc.header, tc.value)
			got := httptest.NewRecorder()
			a.static(got, req)
			if got.Code != tc.status || got.Header().Get("Content-Encoding") != "" {
				t.Fatalf("status %d headers %v", got.Code, got.Header())
			}
			if tc.status == http.StatusPartialContent && got.Body.String() != body[1:6] {
				t.Fatalf("identity range contained %q", got.Body.String())
			}
			if tc.status != http.StatusPartialContent && got.Body.Len() != 0 {
				t.Fatalf("conditional response contained %d bytes", got.Body.Len())
			}
		})
	}
	got := httptest.NewRecorder()
	a.static(got, httptest.NewRequest(http.MethodGet, "/assets/screen-729.js.gz", nil))
	if got.Code != http.StatusNotFound {
		t.Fatalf("internal sidecar exposed with status %d", got.Code)
	}
}
