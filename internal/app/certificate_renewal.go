package app

import (
	"context"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"path/filepath"
	"regexp"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

var certificateRevisionPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// TLSConfig installs a cached provider once for the lifetime of the running
// instance. Renewal uses this same provider; handshakes never read partial files.
func (a *App) TLSConfig() (*tls.Config, error) {
	a.certificateMu.Lock()
	defer a.certificateMu.Unlock()
	if a.managedTLS() {
		if err := a.reconcileCertificateRenewalLocked(a.lifetime); err != nil {
			return nil, err
		}
	}
	if a.certificateProvider == nil {
		provider, err := platform.NewTLSCertificateProvider(a.Config.CertificateFile, a.Config.PrivateKeyFile)
		if err != nil {
			return nil, err
		}
		a.certificateProvider = provider
	}
	return &tls.Config{MinVersion: tls.VersionTLS13, GetCertificate: a.certificateProvider.GetCertificate}, nil
}

func (a *App) certificateStatus(r *http.Request) map[string]any {
	a.certificateMu.Lock()
	defer a.certificateMu.Unlock()
	status := platform.TLSStatus(a.Config.CertificateFile)
	if a.certificateProvider != nil {
		status = a.certificateProvider.Status()
	}
	status["renewalAllowed"] = false
	if a.Config.Development || a.certificateProvider == nil || !a.managedTLS() {
		status["renewalUnavailableCode"] = "certificate_renewal_unavailable"
		return status
	}
	actor := core.ActorFrom(r.Context())
	if actor.Portal != "staff" || a.Engine.CheckApplicationPermissions(r.Context(), actor, core.PermissionRequirements{"settings.manage"}, map[string]int{"system-health": 3}) != nil {
		return status
	}
	var closed bool
	err := a.Engine.DB.QueryRowContext(r.Context(), "SELECT closed FROM application_access WHERE application_id='system-health'").Scan(&closed)
	if (err != nil && !errors.Is(err, sql.ErrNoRows)) || closed {
		return status
	}
	lock, err := core.ReadDataLock(r.Context(), a.Engine.DB, actor, core.DataResource{ApplicationID: "system-health", Type: "certificate", ID: "server"})
	if err != nil || lock.Closed {
		return status
	}
	if _, ok := status["revision"].(string); !ok {
		return status
	}
	status["renewalAllowed"] = true
	return status
}

func (a *App) renewCertificate(w http.ResponseWriter, r *http.Request) {
	actor := core.ActorFrom(r.Context())
	if err := a.Engine.CheckApplicationPermissions(r.Context(), actor, core.PermissionRequirements{"settings.manage"}, map[string]int{"system-health": 3}); err != nil {
		core.Fail(w, r, err)
		return
	}
	var input struct {
		ExpectedRevision string `json:"expectedRevision"`
	}
	if err := core.Decode(r, &input); err != nil {
		core.Fail(w, r, err)
		return
	}
	if !certificateRevisionPattern.MatchString(input.ExpectedRevision) {
		core.Fail(w, r, core.E("invalid_input", 400))
		return
	}
	if core.Key(r) == "" {
		core.Fail(w, r, core.E("idempotency_required", 400))
		return
	}
	a.certificateMu.Lock()
	defer a.certificateMu.Unlock()
	if a.Config.Development || a.certificateProvider == nil || !a.managedTLS() {
		core.Fail(w, r, core.E("certificate_renewal_unavailable", 409))
		return
	}
	if err := a.reconcileCertificateRenewalLocked(r.Context()); err != nil {
		core.Fail(w, r, core.E("certificate_renewal_failed", 500))
		return
	}
	var renewal *platform.TLSRenewal
	result, err := a.Engine.Command(r.Context(), actor, core.Key(r), "certificate.renew", "server", input, func(tx *sql.Tx) (any, error) {
		var caBlob string
		if err := tx.QueryRowContext(r.Context(), "SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&caBlob); err != nil {
			return nil, core.E("certificate_authority_invalid", 409)
		}
		var err error
		renewal, err = platform.PrepareTLSRenewal(a.Vault, caBlob, a.Config.LANOrigin, input.ExpectedRevision)
		if err != nil {
			return nil, certificateRenewalError(err)
		}
		if err = renewal.RecordIntent(actor.ID, core.Key(r)); err != nil {
			return nil, certificateRenewalError(err)
		}
		if err = renewal.Publish(); err != nil {
			return nil, certificateRenewalError(err)
		}
		return renewal.Status(), nil
	})
	if err != nil {
		if renewal != nil {
			ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 5*time.Second)
			rollbackErr := a.reconcileCertificateRenewalLocked(ctx)
			cancel()
			if rollbackErr != nil {
				slog.Error("certificate renewal rollback unavailable", "requestId", core.RequestID(r.Context()))
				err = core.E("certificate_renewal_failed", 500)
			}
		}
		var typed *core.Error
		if !errors.As(err, &typed) {
			err = core.E("certificate_renewal_failed", 500)
		}
		core.Fail(w, r, err)
		return
	}
	if renewal != nil {
		// A committed receipt makes recovery deterministic even if final intent
		// cleanup is temporarily unavailable. Activation itself cannot fail.
		if cleanupErr := renewal.FinishIntent(); cleanupErr != nil {
			slog.Error("certificate renewal cleanup pending", "requestId", core.RequestID(r.Context()))
		}
		a.certificateProvider.Activate(renewal.Certificate())
	}
	w.Header().Set("Cache-Control", "no-store")
	core.Reply(w, http.StatusOK, result)
}

func (a *App) managedTLS() bool {
	return a.Vault != nil && filepath.Clean(a.Config.CertificateFile) == filepath.Join(a.Vault.StateDir(), "tls", "server.crt") &&
		filepath.Clean(a.Config.PrivateKeyFile) == filepath.Join(a.Vault.StateDir(), "tls", "server.key")
}

// Reconcile the authenticated public intent against SQLite's committed receipt
// before TLS activation. Never infer commit from a certificate on disk alone.
// The caller holds certificateMu and the process already owns the instance lock.
func (a *App) reconcileCertificateRenewalLocked(ctx context.Context) error {
	recovery, err := platform.ReadTLSRenewalRecovery(a.Vault)
	if err != nil || recovery == nil {
		return err
	}
	var action, resource, response string
	err = a.Engine.DB.QueryRowContext(ctx, "SELECT action,resource,response FROM commands WHERE actor_id=? AND command_key=?", recovery.ActorID, recovery.CommandKey).Scan(&action, &resource, &response)
	committed := false
	if err == nil {
		var result struct {
			Revision string `json:"revision"`
		}
		if action != "certificate.renew" || resource != "server" || json.Unmarshal([]byte(response), &result) != nil || result.Revision != recovery.Revision {
			return platform.ErrTLSRenewalInvalidAuthority
		}
		committed = true
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err = recovery.Reconcile(committed); err != nil {
		return err
	}
	if a.certificateProvider != nil {
		provider, err := platform.NewTLSCertificateProvider(a.Config.CertificateFile, a.Config.PrivateKeyFile)
		if err != nil {
			return err
		}
		pair, err := provider.GetCertificate(&tls.ClientHelloInfo{})
		if err != nil {
			return err
		}
		a.certificateProvider.Activate(*pair)
	}
	return nil
}

func certificateRenewalError(err error) error {
	switch {
	case errors.Is(err, platform.ErrTLSRenewalChanged):
		return core.E("certificate_changed", 409)
	case errors.Is(err, platform.ErrTLSRenewalInvalidAuthority):
		return core.E("certificate_authority_invalid", 409)
	default:
		return core.E("certificate_renewal_failed", 500)
	}
}
