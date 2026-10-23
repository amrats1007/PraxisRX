package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"net/http"
)

type cloudSetting struct {
	ConfigBlobKey string `json:"configBlobKey"`
	Enabled       bool   `json:"enabled"`
	Endpoint      string `json:"endpoint"`
	Bucket        string `json:"bucket"`
}

func (a *App) cloud(ctx context.Context) (*platform.R2, error) {
	var raw string
	err := a.Engine.DB.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='r2'").Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return platform.NewR2(a.Vault, "")
	}
	if err != nil {
		return nil, err
	}
	var s cloudSetting
	if json.Unmarshal([]byte(raw), &s) != nil {
		return nil, core.E("invalid_configuration", 409)
	}
	return platform.NewR2(a.Vault, s.ConfigBlobKey)
}
func (a *App) cloudSettings(w http.ResponseWriter, r *http.Request) {
	var raw string
	var version int
	err := a.Engine.DB.QueryRowContext(r.Context(), "SELECT value,version FROM settings WHERE key='r2'").Scan(&raw, &version)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		core.Fail(w, r, err)
		return
	}
	var s cloudSetting
	if raw != "" && json.Unmarshal([]byte(raw), &s) != nil {
		core.Fail(w, r, core.E("invalid_configuration", 409))
		return
	}
	core.Reply(w, 200, map[string]any{"enabled": s.Enabled, "endpoint": s.Endpoint, "bucket": s.Bucket, "version": version, "credentialsConfigured": s.ConfigBlobKey != ""})
}
func (a *App) configureCloud(w http.ResponseWriter, r *http.Request) {
	var in struct {
		platform.R2Config
		Version int    `json:"version"`
		Reason  string `json:"reason"`
	}
	if err := core.Decode(r, &in); err != nil {
		core.Fail(w, r, err)
		return
	}
	if in.Reason == "" {
		core.Fail(w, r, core.E("reason_required", 400))
		return
	}
	payload := map[string]any{"enabled": in.Enabled, "endpoint": in.Endpoint, "bucket": in.Bucket, "accessKeyFingerprint": a.Vault.Fingerprint(in.AccessKey), "secretKeyFingerprint": a.Vault.Fingerprint(in.SecretKey), "version": in.Version, "reason": in.Reason}
	result, err := a.Engine.Command(r.Context(), core.ActorFrom(r.Context()), core.Key(r), "backup.r2.configure", "clinic", payload, func(tx *sql.Tx) (any, error) {
		var version int
		err := tx.QueryRowContext(r.Context(), "SELECT version FROM settings WHERE key='r2'").Scan(&version)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return nil, err
		}
		if version != in.Version {
			return nil, core.E("conflict", 409)
		}
		key, err := platform.ConfigureR2(a.Vault, in.R2Config)
		if err != nil {
			return nil, core.E("invalid_configuration", 400)
		}
		value := cloudSetting{key, in.Enabled, in.Endpoint, in.Bucket}
		_, err = tx.ExecContext(r.Context(), "INSERT INTO settings(key,value,version,updated_at) VALUES('r2',?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=excluded.version,updated_at=excluded.updated_at", core.JSON(value), version+1, core.Time(a.Engine.Now()))
		return map[string]any{"enabled": in.Enabled, "endpoint": in.Endpoint, "bucket": in.Bucket, "version": version + 1}, err
	})
	core.Handle(w, r, result, err)
}
func (a *App) uploadCloud(w http.ResponseWriter, r *http.Request) {
	if err := a.Engine.CheckApplicationPermissions(r.Context(), core.ActorFrom(r.Context()), core.PermissionRequirements{"backup.create"}, map[string]int{"backups-cloud": 2}); err != nil {
		core.Fail(w, r, err)
		return
	}
	if core.Key(r) == "" {
		core.Fail(w, r, core.E("idempotency_required", 400))
		return
	}
	ctx, release, err := a.Engine.BeginApplicationWork(r.Context(), "backups-cloud")
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	defer release()
	r = r.WithContext(ctx)
	client, err := a.cloud(r.Context())
	if err != nil {
		core.Fail(w, r, err)
		return
	}
	if !client.Enabled() {
		core.Fail(w, r, core.E("cloud_backup_disabled", 409))
		return
	}
	if err = a.Backup.UploadR2(r.Context(), client); err != nil {
		core.Fail(w, r, core.E("cloud_upload_failed", 503))
		return
	}
	result, err := a.Engine.Command(r.Context(), core.ActorFrom(r.Context()), core.Key(r), "backup.r2.upload", "clinic", map[string]any{}, func(*sql.Tx) (any, error) { return map[string]bool{"uploaded": true}, nil })
	core.Handle(w, r, result, err)
}
