package app

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/internetaccess"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/tunnel"
)

// internetSnapshot is the routing view of the stored settings. Requests read
// it without locks; Reconcile replaces it after every change.
type internetSnapshot struct {
	settings  internetaccess.Settings
	version   int64
	invalid   bool
	access    *platform.CloudflareAccessVerifier
	accessErr error
}

// internetAccess owns the loopback internet listener and the tunnel connector.
type internetAccess struct {
	app      *App
	tokens   internetaccess.TokenStore
	runner   *tunnel.Runner
	probeKey []byte
	client   *http.Client
	install  func(dir string) (tunnel.Spec, string, error)

	current atomic.Pointer[internetSnapshot]

	mu           sync.Mutex
	listener     net.Listener
	server       *http.Server
	port         int
	listenErr    string
	tokenErr     string
	tunnelID     string
	connector    string
	connectorErr string
}

func newInternetAccess(a *App) *internetAccess {
	key := make([]byte, 32)
	rand.Read(key)
	ia := &internetAccess{
		app:      a,
		tokens:   internetaccess.NewTokenStore(a.Config.EffectiveStateDir(), a.Config.Development),
		runner:   tunnel.NewRunner(tunnel.ExecStarter),
		probeKey: key,
		client:   &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		install:  installBundledConnector,
	}
	ia.current.Store(&internetSnapshot{settings: internetaccess.Default()})
	return ia
}

func installBundledConnector(dir string) (tunnel.Spec, string, error) {
	b, err := tunnel.Binary()
	if err != nil {
		return tunnel.Spec{}, "", err
	}
	path, err := tunnel.Install(dir, b)
	if err != nil {
		return tunnel.Spec{}, b.Version, err
	}
	return tunnel.Spec{Executable: path, SHA256: b.SHA256}, b.Version, nil
}

// Like certificate renewal, internet access is a production-only feature.
func (ia *internetAccess) available() bool { return !ia.app.Config.Development }

func (ia *internetAccess) snapshot() *internetSnapshot { return ia.current.Load() }

// load reads the stored row. A damaged row keeps access off rather than guessing.
func (ia *internetAccess) load(ctx context.Context) *internetSnapshot {
	var raw string
	var version int64
	err := ia.app.Engine.DB.QueryRowContext(ctx, "SELECT value,version FROM settings WHERE key='internetAccess'").Scan(&raw, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return &internetSnapshot{settings: internetaccess.Default()}
	}
	if err != nil {
		return &internetSnapshot{settings: internetaccess.Default(), invalid: true}
	}
	settings, err := internetaccess.Parse([]byte(raw))
	if err != nil {
		return &internetSnapshot{settings: internetaccess.Default(), version: version, invalid: true}
	}
	snap := &internetSnapshot{settings: settings, version: version}
	if settings.Access != nil {
		snap.access, snap.accessErr = platform.NewCloudflareAccessVerifier(&platform.CloudflareAccessConfig{Issuer: settings.Access.Issuer, Audience: settings.Access.Audience})
	}
	return snap
}

// Reconcile makes the listener and connector match the stored settings.
func (ia *internetAccess) Reconcile(ctx context.Context) {
	ia.mu.Lock()
	defer ia.mu.Unlock()
	snap := ia.load(ctx)
	ia.current.Store(snap)
	token, parsed, err := ia.tokens.Load()
	ia.tunnelID, ia.tokenErr = parsed.TunnelID, ""
	if err != nil {
		ia.tokenErr = "token_unreadable"
	}
	want := ia.available() && snap.settings.Enabled()
	if !want || ia.port != snap.settings.LocalPort {
		ia.runner.Apply(nil) // stop the connector first so tunnelled sockets close
		ia.stopListenerLocked()
	}
	if !want {
		ia.listenErr = ""
		return
	}
	if ia.listener == nil {
		listener, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(snap.settings.LocalPort)))
		if err != nil {
			ia.listenErr = "port_unavailable"
			ia.runner.Apply(nil)
			return
		}
		ia.listenErr = ""
		ia.listener, ia.port = listener, snap.settings.LocalPort
		ia.server = &http.Server{Handler: ia.app.Handler("internet"), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 90 * time.Second, MaxHeaderBytes: 1 << 20}
		go ia.server.Serve(listener)
	}
	if token == "" {
		ia.runner.Apply(nil)
		return
	}
	spec, version, err := ia.install(ia.tokens.Dir())
	ia.connector, ia.connectorErr = version, ""
	if err != nil {
		ia.connectorErr = "connector_unavailable"
		ia.runner.Apply(nil)
		return
	}
	spec.Token = token
	ia.runner.Apply(&spec)
}

func (ia *internetAccess) Close() {
	ia.mu.Lock()
	defer ia.mu.Unlock()
	ia.runner.Apply(nil)
	ia.stopListenerLocked()
}

func (ia *internetAccess) stopListenerLocked() {
	if ia.server != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		if ia.server.Shutdown(ctx) != nil {
			ia.server.Close()
		}
		cancel()
	}
	ia.server, ia.listener, ia.port = nil, nil, 0
}

type internetTokenStatus struct {
	Configured bool   `json:"configured"`
	TunnelID   string `json:"tunnelId,omitempty"`
	Error      string `json:"error,omitempty"`
}

type internetStatus struct {
	Available      bool                `json:"available"`
	Listener       string              `json:"listener"`
	Token          internetTokenStatus `json:"token"`
	Connector      string              `json:"connector,omitempty"`
	ConnectorError string              `json:"connectorError,omitempty"`
	Tunnel         tunnel.Status       `json:"tunnel"`
	Invalid        bool                `json:"invalidConfiguration,omitempty"`
}

func (ia *internetAccess) Status() internetStatus {
	ia.mu.Lock()
	defer ia.mu.Unlock()
	listener := "off"
	switch {
	case ia.listenErr != "":
		listener = ia.listenErr
	case ia.listener != nil:
		listener = "listening"
	}
	return internetStatus{
		Available: ia.available(), Listener: listener,
		Token:     internetTokenStatus{Configured: ia.tunnelID != "", TunnelID: ia.tunnelID, Error: ia.tokenErr},
		Connector: ia.connector, ConnectorError: ia.connectorErr,
		Tunnel: ia.runner.Status(), Invalid: ia.snapshot().invalid,
	}
}

func (ia *internetAccess) proof(nonce, host string) string {
	mac := hmac.New(sha256.New, ia.probeKey)
	mac.Write([]byte(nonce + "|" + strings.ToLower(host)))
	return hex.EncodeToString(mac.Sum(nil))
}

// StartInternetAccess applies the stored configuration in the background and
// releases the listener and connector when ctx ends.
func (a *App) StartInternetAccess(ctx context.Context) {
	go func() {
		a.internet.Reconcile(ctx)
		<-ctx.Done()
		a.internet.Close()
	}()
}

func (a *App) internetOrigins() []string {
	settings := a.internet.snapshot().settings
	var origins []string
	for _, portal := range []string{"staff", "guardian"} {
		if origin := settings.Origin(portal); origin != "" && !slices.Contains(origins, origin) {
			origins = append(origins, origin)
		}
	}
	return origins
}

func (a *App) internetPortalOrigins() (string, string) {
	settings := a.internet.snapshot().settings
	return settings.Origin("staff"), settings.Origin("guardian")
}

func (a *App) internetHealth() map[string]any {
	settings := a.internet.snapshot().settings
	status := a.internet.Status()
	return map[string]any{
		"enabled": settings.Enabled(), "mode": settings.Mode,
		"listener": status.Listener, "tokenConfigured": status.Token.Configured,
		"connectorError": status.ConnectorError, "tunnel": status.Tunnel,
		"invalidConfiguration": status.Invalid,
	}
}

// internetRequestAllowed applies the public-address rules before any other work.
func (a *App) internetRequestAllowed(w http.ResponseWriter, r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if address := net.ParseIP(host); err != nil || address == nil || !address.IsLoopback() {
		core.Fail(w, r, core.E("forbidden", http.StatusForbidden))
		return false
	}
	snap := a.internet.snapshot()
	decision := internetaccess.Decide(snap.settings, r.Host, r.Method, r.URL.Path, r.URL.RequestURI())
	if decision.Redirect != "" {
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, decision.Redirect, http.StatusTemporaryRedirect)
		return false
	}
	if decision.Code != "" {
		w.Header().Set("Cache-Control", "no-store")
		core.Fail(w, r, core.E(decision.Code, decision.Status))
		return false
	}
	if snap.settings.Access != nil && strings.HasPrefix(r.URL.Path, "/api/v1/staff/") && (snap.accessErr != nil || snap.access.VerifyRequest(r) != nil) {
		w.Header().Set("Cache-Control", "no-store")
		core.Fail(w, r, core.E("cloudflare_access_required", http.StatusForbidden))
		return false
	}
	if ip := net.ParseIP(r.Header.Get("CF-Connecting-IP")); ip != nil {
		r.RemoteAddr = net.JoinHostPort(ip.String(), "0")
	}
	return true
}
