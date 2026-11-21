package app

import (
	"context"
	"crypto/subtle"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
	"net"
	"net/http"
	"strings"
)

func (a *App) updateState() (*platform.UpdateBarrier, error) {
	if a.updateRead == nil {
		return nil, nil
	}
	return a.updateRead()
}
func (a *App) updateWorkAllowed() bool { b, err := a.updateState(); return err == nil && b == nil }
func (a *App) updateWriter(work func(context.Context) error) func(context.Context) error {
	return func(ctx context.Context) error {
		if !a.updateWorkAllowed() {
			return platform.ErrUpdateMaintenance
		}
		return work(ctx)
	}
}

// This runs before authentication middleware (which can write session state),
// portal forwarding, static content, or websocket upgrades.
func (a *App) updateRequest(w http.ResponseWriter, r *http.Request) bool {
	b, err := a.updateState()
	if b == nil && err == nil {
		if r.URL.Path == "/api/v1/public/update-readiness" {
			core.Fail(w, r, core.E("not_found", 404))
			return true
		}
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	if err != nil || r.URL.Path != "/api/v1/public/update-readiness" || r.Method != "GET" {
		core.Fail(w, r, core.E("update_maintenance", 503))
		return true
	}
	host, _, e := net.SplitHostPort(r.RemoteAddr)
	ip := net.ParseIP(host)
	token := r.Header.Get("X-PraxisRX-Update-Token")
	if e != nil || ip == nil || !ip.IsLoopback() || subtle.ConstantTimeCompare([]byte(token), []byte(b.Token)) != 1 {
		core.Fail(w, r, core.E("forbidden", 403))
		return true
	}
	descriptor := platform.CurrentReleaseDescriptor(Version)
	// Rebuilds keep the product version, so the version alone cannot show that
	// the updated executable (not the previous one) is the process answering.
	identity := platform.CurrentBuildIdentity()
	targetRunning := identity.ExecutableIdentityState == "measured" && strings.EqualFold(identity.ExecutableSHA256, b.TargetSHA256)
	var schema int
	database := a.Engine.DB.QueryRowContext(r.Context(), "SELECT MAX(version) FROM schema_version").Scan(&schema) == nil && schema == store.SchemaVersion
	keys, recovery, backup := a.Backup.UpdateReadiness()
	if b.TargetVersion != descriptor.Version || !targetRunning || !database || !keys || !recovery || !backup {
		core.Fail(w, r, core.E("update_readiness_unavailable", 503))
		return true
	}
	core.Reply(w, 200, map[string]any{"release": descriptor, "database": database, "keys": keys, "recovery": recovery, "backup": backup})
	return true
}
