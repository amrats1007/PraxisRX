package app

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestStaticGzipServesCompressedHashedAssets(t *testing.T) {
	script := strings.Repeat("console.log('praxis');\n", 400)
	assets := fstest.MapFS{"assets/app.js": {Data: []byte(script)}, "assets/font.woff2": {Data: []byte("binary")}}
	var g staticGzip

	request := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	request.Header.Set("Accept-Encoding", "br, gzip;q=0.8")
	response := httptest.NewRecorder()
	if !g.serve(response, request, assets, "assets/app.js") {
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
		if g.serve(httptest.NewRecorder(), r, assets, "assets/app.js") {
			t.Fatalf("%s: served compressed", name)
		}
	}
	font := httptest.NewRequest(http.MethodGet, "/assets/font.woff2", nil)
	font.Header.Set("Accept-Encoding", "gzip")
	if g.serve(httptest.NewRecorder(), font, assets, "assets/font.woff2") {
		t.Fatal("already-compressed font was recompressed")
	}
}
