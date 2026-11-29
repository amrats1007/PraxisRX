package app

import (
	"bytes"
	"compress/gzip"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
)

// staticGzip serves the embedded, content-hashed build assets gzip-compressed.
// Only immutable static text is compressed; API responses are never compressed
// here, so secrets such as CSRF tokens are not exposed to compression oracles.
type staticGzip struct {
	mu    sync.Mutex
	cache map[string][]byte
}

var gzipExtensions = map[string]bool{".js": true, ".mjs": true, ".css": true, ".svg": true, ".json": true, ".txt": true, ".map": true}

func acceptsGzip(r *http.Request) bool {
	for _, part := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
		fields := strings.Split(strings.TrimSpace(part), ";")
		if !strings.EqualFold(strings.TrimSpace(fields[0]), "gzip") {
			continue
		}
		for _, param := range fields[1:] {
			if q := strings.TrimSpace(param); strings.HasPrefix(q, "q=") {
				if v, err := strconv.ParseFloat(q[2:], 64); err == nil && v == 0 {
					return false
				}
			}
		}
		return true
	}
	return false
}

// serve writes the compressed asset and reports whether it did. Callers fall
// back to the uncompressed file server whenever it returns false.
func (g *staticGzip) serve(w http.ResponseWriter, r *http.Request, assets fs.FS, name string) bool {
	if (r.Method != http.MethodGet && r.Method != http.MethodHead) || r.Header.Get("Range") != "" || !gzipExtensions[path.Ext(name)] || !acceptsGzip(r) {
		return false
	}
	body, ok := g.compressed(assets, name)
	if !ok {
		return false
	}
	header := w.Header()
	if contentType := mime.TypeByExtension(path.Ext(name)); contentType != "" {
		header.Set("Content-Type", contentType)
	}
	header.Set("Content-Encoding", "gzip")
	header.Add("Vary", "Accept-Encoding")
	header.Set("Content-Length", strconv.Itoa(len(body)))
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		w.Write(body)
	}
	return true
}

func (g *staticGzip) compressed(assets fs.FS, name string) ([]byte, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if body, ok := g.cache[name]; ok {
		return body, body != nil
	}
	if g.cache == nil {
		g.cache = map[string][]byte{}
	}
	raw, err := fs.ReadFile(assets, name)
	if err != nil {
		return nil, false
	}
	var out bytes.Buffer
	writer, _ := gzip.NewWriterLevel(&out, gzip.BestCompression)
	writer.Write(raw)
	if writer.Close() != nil || out.Len() >= len(raw) {
		g.cache[name] = nil // Not worth compressing; remember to serve as is.
		return nil, false
	}
	g.cache[name] = out.Bytes()
	return g.cache[name], true
}
