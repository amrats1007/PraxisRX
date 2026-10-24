package app

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/url"
	"time"
)

func (a *App) pwaManifest(w http.ResponseWriter, r *http.Request) {
	data, err := fs.ReadFile(a.assets, "manifest.webmanifest")
	var manifest map[string]json.RawMessage
	if err != nil || json.Unmarshal(data, &manifest) != nil || manifest == nil {
		http.Error(w, "PWA manifest unavailable", http.StatusServiceUnavailable)
		return
	}
	// Chrome desktop requires the full manifest ID for installed-app detection.
	// Resolve it against this host so LAN and remote installations keep their
	// existing identities. Production reverse-proxy origins also use HTTPS.
	scheme := "https"
	if a.Config.Development && r.TLS == nil {
		scheme = "http"
	}
	id := (&url.URL{Scheme: scheme, Host: r.Host, Path: "/"}).String()
	manifest["related_applications"], _ = json.Marshal([]map[string]string{{
		"platform": "webapp", "url": "/manifest.webmanifest", "id": id,
	}})
	data, err = json.Marshal(manifest)
	if err != nil {
		http.Error(w, "PWA manifest unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/manifest+json")
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "manifest.webmanifest", time.Time{}, bytes.NewReader(data))
}
