package app

import (
	"bytes"
	"compress/gzip"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
)

// staticGzip serves precompressed public build files. The cache is for older
// builds, whose immutable assets may need to be compressed on their first use.
type staticGzip struct {
	cache sync.Map
}

type compressedStaticAsset struct {
	once sync.Once
	body []byte
}

var gzipExtensions = map[string]bool{".js": true, ".mjs": true, ".css": true, ".svg": true, ".json": true, ".txt": true, ".map": true}

func gzipAsset(name string) bool {
	if strings.HasPrefix(name, "assets/") {
		return gzipExtensions[path.Ext(name)]
	}
	switch name {
	case "index.html", "sw.js", "startup.js", "pwa-install.js", "shell-assets.json", "THIRD-PARTY-NOTICES.txt":
		return true
	}
	return false
}

func acceptsGzip(r *http.Request) bool {
	for _, part := range strings.Split(strings.Join(r.Header.Values("Accept-Encoding"), ","), ",") {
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

// serve selects a gzip representation for a public file that exists. Range
// requests use the original file and its uncompressed byte offsets.
func (g *staticGzip) serve(w http.ResponseWriter, r *http.Request, assets fs.FS, name string, info fs.FileInfo) bool {
	if !gzipAsset(name) {
		return false
	}
	w.Header().Add("Vary", "Accept-Encoding")
	// Serve the same JavaScript media type for either encoding on every host.
	if ext := path.Ext(name); ext == ".js" || ext == ".mjs" {
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
	}
	if r.Header.Get("Range") != "" || !acceptsGzip(r) {
		return false
	}
	modified := info.ModTime()
	if name == "index.html" {
		modified = time.Time{} // The canonical document has no Last-Modified validator.
	}
	if file, err := assets.Open(name + ".gz"); err == nil {
		defer file.Close()
		sidecar, ok := file.(io.ReadSeeker)
		if stat, err := file.Stat(); ok && err == nil && stat.Mode().IsRegular() && stat.Size() < info.Size() {
			serveGzipAsset(w, r, name, modified, sidecar)
			return true
		}
	}
	if !strings.HasPrefix(name, "assets/") {
		return false
	}
	if body := g.compressed(assets, name); body != nil {
		serveGzipAsset(w, r, name, modified, bytes.NewReader(body))
		return true
	}
	return false
}

func serveGzipAsset(w http.ResponseWriter, r *http.Request, name string, modified time.Time, body io.ReadSeeker) {
	if w.Header().Get("Content-Type") == "" {
		contentType := mime.TypeByExtension(path.Ext(name))
		if contentType == "" {
			contentType = "text/plain; charset=utf-8"
		}
		w.Header().Set("Content-Type", contentType)
	}
	http.ServeContent(gzipAssetResponse{w}, r, name, modified, body)
}

type gzipAssetResponse struct{ http.ResponseWriter }

func (w gzipAssetResponse) WriteHeader(status int) {
	// ServeContent can set the length from the encoded file and apply
	// preconditions before marking a successful response as gzip encoded.
	if status == http.StatusOK {
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Del("Accept-Ranges")
	}
	w.ResponseWriter.WriteHeader(status)
}

func (g *staticGzip) compressed(assets fs.FS, name string) []byte {
	value, ok := g.cache.Load(name)
	if !ok {
		value, _ = g.cache.LoadOrStore(name, &compressedStaticAsset{})
	}
	entry := value.(*compressedStaticAsset)
	entry.once.Do(func() {
		raw, err := fs.ReadFile(assets, name)
		if err != nil {
			g.cache.Delete(name)
			return
		}
		var out bytes.Buffer
		writer, _ := gzip.NewWriterLevel(&out, gzip.BestCompression)
		writer.Write(raw)
		if writer.Close() == nil && out.Len() < len(raw) {
			entry.body = out.Bytes()
		}
	})
	return entry.body
}
