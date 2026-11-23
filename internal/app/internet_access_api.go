package app

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/internetaccess"
)

var probeNoncePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

func (a *App) registerInternetAccess() {
	mw := a.Auth.Middleware
	a.mux.Handle("GET /api/v1/staff/settings/internet-access", mw("settings.manage", a.internetAccessRead))
	a.mux.Handle("PUT /api/v1/staff/settings/internet-access", mw("settings.manage", a.internetAccessSave))
	a.mux.Handle("POST /api/v1/staff/settings/internet-access/test", mw("settings.manage", a.internetAccessTest))
	a.mux.HandleFunc("GET /api/v1/public/internet-access/probe/{nonce}", a.internetAccessProbe)
}

func (a *App) requireInternetAccessLevel(r *http.Request, level int) error {
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" {
		return core.E("forbidden", 403)
	}
	return a.Engine.CheckApplicationPermissions(r.Context(), actor, core.PermissionRequirements{"settings.manage"}, map[string]int{"internet-access": level})
}

type internetAccessView struct {
	Version     int64                   `json:"version"`
	Value       internetaccess.Settings `json:"value"`
	Status      internetStatus          `json:"status"`
	Listener    string                  `json:"listener"`
	CanChange   bool                    `json:"canChange"`
	BlockedCode string                  `json:"blockedCode,omitempty"`
}

func (a *App) internetAccessView(r *http.Request) internetAccessView {
	snap := a.internet.snapshot()
	view := internetAccessView{Version: snap.version, Value: snap.settings, Status: a.internet.Status(), Listener: core.ListenerFrom(r.Context()), CanChange: true}
	switch {
	case !a.internet.available():
		view.CanChange, view.BlockedCode = false, "internet_access_unavailable"
	case view.Listener != "lan":
		view.CanChange, view.BlockedCode = false, "internet_access_local_only"
	}
	return view
}

func (a *App) internetAccessRead(w http.ResponseWriter, r *http.Request) {
	if err := a.requireInternetAccessLevel(r, 1); err != nil {
		core.Fail(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	core.Reply(w, http.StatusOK, a.internetAccessView(r))
}

type internetAccessUpdate struct {
	Version         int64           `json:"version"`
	CurrentPassword string          `json:"currentPassword"`
	Value           json.RawMessage `json:"value"`
	Token           string          `json:"token,omitempty"`
	RemoveToken     bool            `json:"removeToken,omitempty"`
	ClearRetired    bool            `json:"clearRetired,omitempty"`
}

func lanPort(listen string) int {
	_, port, err := net.SplitHostPort(listen)
	if err != nil {
		return 0
	}
	n, _ := net.LookupPort("tcp", port)
	return n
}

func (a *App) internetAccessSave(w http.ResponseWriter, r *http.Request) {
	if err := a.requireInternetAccessLevel(r, 3); err != nil {
		core.Fail(w, r, err)
		return
	}
	if core.Key(r) == "" {
		core.Fail(w, r, core.E("idempotency_required", 400))
		return
	}
	if !a.internet.available() {
		core.Fail(w, r, core.E("internet_access_unavailable", 409))
		return
	}
	var input internetAccessUpdate
	if err := core.Decode(r, &input); err != nil {
		core.Fail(w, r, err)
		return
	}
	actor := core.ActorFrom(r.Context())
	if err := a.Auth.ConfirmPassword(r, actor, input.CurrentPassword); err != nil {
		core.Fail(w, r, err)
		return
	}
	next, err := internetaccess.Parse(input.Value)
	if err != nil || next.LocalPort == lanPort(a.Config.Listen) || input.Token != "" && input.RemoveToken {
		core.Fail(w, r, core.E("invalid_configuration", 400))
		return
	}
	var token internetaccess.TunnelToken
	if input.Token != "" {
		if token, err = internetaccess.ParseToken(input.Token); err != nil {
			core.Fail(w, r, core.E("invalid_tunnel_token", 400))
			return
		}
	}
	listener := core.ListenerFrom(r.Context())
	if listener != "lan" && (input.ClearRetired || !internetaccess.OnlyTurnsOff(a.internet.snapshot().settings, next, input.Token != "" || input.RemoveToken)) {
		core.Fail(w, r, core.E("internet_access_local_only", 403))
		return
	}
	// The token and password never enter the command log: only a fingerprint
	// and the non-secret tunnel ID identify which tunnel was configured.
	audit := map[string]any{"value": next, "tokenChanged": input.Token != "", "removeToken": input.RemoveToken, "clearRetired": input.ClearRetired, "listener": listener}
	if input.Token != "" {
		audit["tunnelId"] = token.TunnelID
		audit["tokenFingerprint"] = a.Vault.Fingerprint(input.Token)
	}
	_, err = a.Engine.Command(r.Context(), actor, core.Key(r), "internetAccess.update", "internetAccess", audit, func(tx *sql.Tx) (any, error) {
		var raw string
		var version int64
		err := tx.QueryRowContext(r.Context(), "SELECT value,version FROM settings WHERE key='internetAccess'").Scan(&raw, &version)
		stored := internetaccess.Default()
		if err == nil {
			if parsed, parseErr := internetaccess.Parse([]byte(raw)); parseErr == nil {
				stored = parsed
			}
		} else if !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if version != input.Version {
			return nil, core.E("conflict", 409)
		}
		value := internetaccess.Retire(stored, next)
		if input.ClearRetired {
			value.RetiredHosts = nil
		}
		if _, err = tx.ExecContext(r.Context(), `INSERT INTO settings(key,value,version,updated_at) VALUES('internetAccess',?,1,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1,updated_at=excluded.updated_at`, core.JSON(value), core.Now()); err != nil {
			return nil, err
		}
		return map[string]any{"version": version + 1}, nil
	})
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	var tokenErr error
	if input.Token != "" {
		tokenErr = a.internet.tokens.Save(input.Token)
	} else if input.RemoveToken {
		tokenErr = a.internet.tokens.Remove()
	}
	if listener == "internet" {
		// Switching off stops the very tunnel carrying this reply, so publish
		// the new routing first, answer, and stop the connector afterwards.
		a.internet.current.Store(a.internet.load(r.Context()))
		core.Reply(w, http.StatusOK, a.internetAccessView(r))
		go a.internet.Reconcile(a.lifetime)
		return
	}
	a.internet.Reconcile(a.lifetime)
	if tokenErr != nil {
		core.Fail(w, r, core.E("tunnel_token_write_failed", 500))
		return
	}
	core.Reply(w, http.StatusOK, a.internetAccessView(r))
}

type probeResult struct {
	Host    string   `json:"host"`
	Portals []string `json:"portals"`
	Result  string   `json:"result"`
	Status  int      `json:"status,omitempty"`
}

func (a *App) internetAccessTest(w http.ResponseWriter, r *http.Request) {
	if err := a.requireInternetAccessLevel(r, 3); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !a.internet.available() {
		core.Fail(w, r, core.E("internet_access_unavailable", 409))
		return
	}
	settings := a.internet.snapshot().settings
	results := []probeResult{}
	for _, host := range settings.Hosts() {
		staff, guardian := settings.PortalsAt(host)
		portals := []string{}
		if staff {
			portals = append(portals, "staff")
		}
		if guardian {
			portals = append(portals, "guardian")
		}
		result, status := a.internet.probe(r.Context(), host)
		results = append(results, probeResult{Host: host, Portals: portals, Result: result, Status: status})
	}
	core.Reply(w, http.StatusOK, map[string]any{"results": results, "status": a.internet.Status()})
}

// probe asks the public address for an HMAC of a fresh nonce. Only this
// process can produce it, so "ok" proves the address reaches this clinic.
func (ia *internetAccess) probe(ctx context.Context, host string) (string, int) {
	raw := make([]byte, 32)
	rand.Read(raw)
	nonce := base64.RawURLEncoding.EncodeToString(raw)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://"+host+"/api/v1/public/internet-access/probe/"+nonce, nil)
	if err != nil {
		return "unreachable", 0
	}
	resp, err := ia.client.Do(req)
	if err != nil {
		return "unreachable", 0
	}
	defer resp.Body.Close()
	if location, err := resp.Location(); err == nil && strings.HasSuffix(location.Hostname(), ".cloudflareaccess.com") {
		return "access_protected", resp.StatusCode
	}
	switch resp.StatusCode {
	case http.StatusOK:
		var body struct {
			Data struct {
				Proof string `json:"proof"`
			} `json:"data"`
		}
		if json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&body) == nil && hmac.Equal([]byte(body.Data.Proof), []byte(ia.proof(nonce, host))) {
			return "ok", resp.StatusCode
		}
		return "wrong_destination", resp.StatusCode
	case 502, 530:
		return "tunnel_not_connected", resp.StatusCode
	default:
		return "wrong_destination", resp.StatusCode
	}
}

func (a *App) internetAccessProbe(w http.ResponseWriter, r *http.Request) {
	nonce := r.PathValue("nonce")
	if core.ListenerFrom(r.Context()) != "internet" || !probeNoncePattern.MatchString(nonce) {
		core.Fail(w, r, core.E("not_found", 404))
		return
	}
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	w.Header().Set("Cache-Control", "no-store")
	core.Reply(w, http.StatusOK, map[string]string{"proof": a.internet.proof(nonce, host)})
}
