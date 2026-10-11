//go:build windows

package setup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"io"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"time"
)

func waitUpdateReady(ctx context.Context, m *updateManifest) error {
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	root, e := readUpdatePrivate(ctx, filepath.Join(m.Plan.Runtime.StateDir, "tls", "root-ca.crt"), 1<<20)
	if e != nil {
		return e
	}
	origin, e := url.Parse(m.Plan.Runtime.LANOrigin)
	if e != nil {
		return e
	}
	tls, e := healthTLS(root, origin.Hostname())
	if e != nil {
		return e
	}
	transport := &http.Transport{TLSClientConfig: tls, DialContext: func(c context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 3 * time.Second}).DialContext(c, network, "127.0.0.1:8443")
	}}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("unexpected update readiness redirect") }}
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	for {
		req, e := http.NewRequestWithContext(ctx, http.MethodGet, m.Plan.Runtime.LANOrigin+"/api/v1/public/update-readiness", nil)
		if e != nil {
			return e
		}
		req.Header.Set("X-PraxisRX-Update-Token", m.Token)
		response, e := client.Do(req)
		if e == nil {
			raw, readErr := io.ReadAll(io.LimitReader(response.Body, 64<<10))
			response.Body.Close()
			if response.StatusCode == 200 && readErr == nil && validateUpdateReadiness(raw, m.Target) == nil {
				return nil
			}
		}
		select {
		case <-ctx.Done():
			return errors.New("target did not reach authenticated schema, key, recovery and backup readiness")
		case <-ticker.C:
		}
	}
}
func validateUpdateReadiness(raw []byte, target UpdateRelease) error {
	var envelope struct {
		Data struct {
			Release  platform.ReleaseDescriptor `json:"release"`
			Database bool                       `json:"database"`
			Keys     bool                       `json:"keys"`
			Recovery bool                       `json:"recovery"`
			Backup   bool                       `json:"backup"`
		} `json:"data"`
	}
	if len(raw) > 64<<10 || decodeRepairJSON(raw, &envelope, true) != nil {
		return errors.New("invalid update readiness response")
	}
	d := envelope.Data
	want := platform.ReleaseDescriptor{Version: target.Version, Architecture: target.Architecture, SchemaVersion: target.SchemaVersion, MinSchemaVersion: target.MinSchemaVersion, MaxSchemaVersion: target.MaxSchemaVersion, UpdateProtocol: target.UpdateProtocol}
	if d.Release != want || !d.Database || !d.Keys || !d.Recovery || !d.Backup {
		return errors.New("target release readiness is incomplete")
	}
	return nil
}
