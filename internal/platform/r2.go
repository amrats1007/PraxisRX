package platform

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var ErrCloudDisabled = errors.New("cloud backup is disabled")

type R2Config struct {
	Enabled   bool   `json:"enabled"`
	Endpoint  string `json:"endpoint"`
	Bucket    string `json:"bucket"`
	AccessKey string `json:"accessKey"`
	SecretKey string `json:"secretKey"`
}
type R2 struct {
	config   R2Config
	endpoint *url.URL
	client   *http.Client
}

func ConfigureR2(v *Vault, cfg R2Config) (string, error) {
	if _, err := r2Client(v, cfg); err != nil {
		return "", err
	}
	b, err := json.Marshal(cfg)
	if err != nil {
		return "", err
	}
	return v.Put(b)
}
func NewR2(v *Vault, configKey string) (*R2, error) {
	if configKey == "" {
		return &R2{}, nil
	}
	if v == nil {
		return nil, fmt.Errorf("encrypted vault required")
	}
	raw, err := v.Get(configKey)
	if err != nil {
		return nil, err
	}
	var cfg R2Config
	if json.Unmarshal(raw, &cfg) != nil {
		return nil, fmt.Errorf("invalid encrypted cloud configuration")
	}
	return r2Client(v, cfg)
}
func r2Client(v *Vault, cfg R2Config) (*R2, error) {
	r := &R2{config: cfg}
	if !cfg.Enabled {
		return r, nil
	}
	u, err := url.Parse(cfg.Endpoint)
	if err != nil || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || u.Host == "" {
		return nil, fmt.Errorf("invalid cloud endpoint")
	}
	if u.Scheme != "https" && !(v != nil && v.development && u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1")) {
		return nil, fmt.Errorf("cloud endpoint requires HTTPS")
	}
	if !regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`).MatchString(cfg.Bucket) || strings.Contains(cfg.Bucket, "..") || cfg.AccessKey == "" || cfg.SecretKey == "" || len(cfg.AccessKey) > 256 || len(cfg.SecretKey) > 256 || strings.ContainsAny(cfg.AccessKey, "\r\n/") {
		return nil, fmt.Errorf("invalid cloud credentials or bucket")
	}
	r.endpoint = u
	r.client = &http.Client{Timeout: 2 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return r, nil
}
func (r *R2) Enabled() bool { return r != nil && r.config.Enabled }

// Upload performs one authenticated network attempt. Callers retain local success and retry failures later.
func (r *R2) Upload(ctx context.Context, artifactPath string) error {
	if !r.Enabled() {
		return ErrCloudDisabled
	}
	hash, err := fileHash(artifactPath)
	if err != nil {
		return err
	}
	return r.uploadObject(ctx, artifactPath, "backups/"+hash+".enc")
}
func (r *R2) uploadObject(ctx context.Context, path, key string) error {
	if !r.Enabled() {
		return ErrCloudDisabled
	}
	if err := rejectSymlink(path); err != nil {
		return err
	}
	f, err := openImmutableForUpload(path)
	if err != nil {
		return err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || info.Size() > 5<<30 {
		return fmt.Errorf("cloud object requires multipart upload above 5 GB")
	}
	h := sha256.New()
	if _, err = io.Copy(h, contextReader{ctx, f}); err != nil {
		return err
	}
	payloadHash := hex.EncodeToString(h.Sum(nil))
	if _, err = f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	u := *r.endpoint
	u.Path = "/" + r.config.Bucket + "/" + key
	u.RawPath = ""
	req, err := http.NewRequestWithContext(ctx, "PUT", u.String(), f)
	if err != nil {
		return err
	}
	req.ContentLength = info.Size()
	stamp := time.Now().UTC()
	req.Header.Set("x-amz-date", stamp.Format("20060102T150405Z"))
	req.Header.Set("x-amz-content-sha256", payloadHash)
	req.Header.Set("Content-Type", "application/octet-stream")
	signR2(req, r.config.AccessKey, r.config.SecretKey, payloadHash, stamp)
	response, err := r.client.Do(req)
	if err != nil {
		return fmt.Errorf("cloud transport failed")
	}
	defer response.Body.Close()
	io.Copy(io.Discard, io.LimitReader(response.Body, 64<<10))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("cloud upload rejected with status %d", response.StatusCode)
	}
	return nil
}
func signR2(req *http.Request, access, secret, payloadHash string, stamp time.Time) {
	day := stamp.Format("20060102")
	scope := day + "/auto/s3/aws4_request"
	signed := "host;x-amz-content-sha256;x-amz-date"
	canonicalHeaders := "host:" + req.URL.Host + "\n" + "x-amz-content-sha256:" + payloadHash + "\n" + "x-amz-date:" + req.Header.Get("x-amz-date") + "\n"
	canonical := req.Method + "\n" + req.URL.EscapedPath() + "\n" + req.URL.Query().Encode() + "\n" + canonicalHeaders + "\n" + signed + "\n" + payloadHash
	hash := sha256.Sum256([]byte(canonical))
	message := "AWS4-HMAC-SHA256\n" + stamp.Format("20060102T150405Z") + "\n" + scope + "\n" + hex.EncodeToString(hash[:])
	k := hmacSHA([]byte("AWS4"+secret), day)
	k = hmacSHA(k, "auto")
	k = hmacSHA(k, "s3")
	k = hmacSHA(k, "aws4_request")
	signature := hex.EncodeToString(hmacSHA(k, message))
	req.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+access+"/"+scope+", SignedHeaders="+signed+", Signature="+signature)
}
func hmacSHA(key []byte, text string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(text))
	return h.Sum(nil)
}

// UploadR2 uploads all objects and the encrypted snapshot manifest before its recovery envelope.
// Successful objects are addressed by ciphertext hash; a failed call can safely be retried later.
func (b *Backup) UploadR2(ctx context.Context, r *R2) (err error) {
	ctx, release, err := b.e.BeginApplicationWork(ctx, "backups-cloud")
	if err != nil {
		return err
	}
	defer release()
	if !r.Enabled() {
		b.cloudEnabled.Store(false)
		return ErrCloudDisabled
	}
	b.cloudEnabled.Store(true)
	defer func() {
		b.state.Lock()
		defer b.state.Unlock()
		if err != nil {
			b.lastCloudError = "cloud_upload_failed"
		} else {
			b.lastCloudError = ""
			b.lastCloudSuccess = b.e.Now()
		}
	}()
	b.mu.Lock()
	if !b.Ready() || len(b.catalog) == 0 {
		b.mu.Unlock()
		return fmt.Errorf("local snapshot required")
	}
	meta := b.catalog[0]
	for _, m := range b.catalog {
		if m.CreatedAt > meta.CreatedAt {
			meta = m
		}
	}
	// The immutable objects may be uploaded without holding the local snapshot
	// lock. Retention can remove an older object during an upload; that produces
	// a retryable cloud failure instead of stopping mandatory local backups.
	objects := make(map[string]string, len(meta.Objects))
	for key, hash := range meta.Objects {
		objects[key] = hash
	}
	meta.Objects = objects
	b.mu.Unlock()
	for _, hash := range meta.Objects {
		if err := r.uploadObject(ctx, filepath.Join(b.repository, "objects", hash+".blob"), "objects/"+hash+".blob"); err != nil {
			return err
		}
	}
	if err := r.uploadObject(ctx, filepath.Join(b.repository, "snapshots", meta.ID+".enc"), "snapshots/"+meta.ID+".enc"); err != nil {
		return err
	}
	return r.uploadObject(ctx, filepath.Join(b.v.StateDir(), "keys", "recovery.pkg"), "recovery/"+b.v.Fingerprint("recovery envelope v1")+".pkg")
}
