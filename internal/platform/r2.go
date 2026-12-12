package platform

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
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

// deleteObject removes one object. A missing object counts as removed.
func (r *R2) deleteObject(ctx context.Context, key string) error {
	status, err := r.emptyRequest(ctx, "DELETE", key)
	if err != nil {
		return err
	}
	if status == http.StatusNotFound || (status >= 200 && status < 300) {
		return nil
	}
	return fmt.Errorf("cloud delete rejected with status %d", status)
}

// Bounds for one bucket listing: a page holds at most 1000 keys, so 4 MiB is
// ample, and 1000 pages cover a million objects.
const (
	cloudListPageLimit = 4 << 20
	cloudListMaxPages  = 1000
)

// listObjects returns every key under prefix, a thousand per request
// (ListObjectsV2). Any failure returns an error, never a partial answer, so an
// outage never looks like data loss.
func (r *R2) listObjects(ctx context.Context, prefix string) (map[string]bool, error) {
	keys := map[string]bool{}
	token := ""
	for page := 0; page < cloudListMaxPages; page++ {
		query := url.Values{"list-type": {"2"}, "prefix": {prefix}, "max-keys": {"1000"}}
		if token != "" {
			query.Set("continuation-token", token)
		}
		response, err := r.signedRequest(ctx, "GET", "", query)
		if err != nil {
			return nil, err
		}
		body, err := io.ReadAll(io.LimitReader(response.Body, cloudListPageLimit+1))
		response.Body.Close()
		if err != nil {
			return nil, fmt.Errorf("cloud transport failed")
		}
		if response.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("cloud listing rejected with status %d", response.StatusCode)
		}
		if len(body) > cloudListPageLimit {
			return nil, fmt.Errorf("cloud listing page too large")
		}
		var result struct {
			IsTruncated           bool   `xml:"IsTruncated"`
			NextContinuationToken string `xml:"NextContinuationToken"`
			Contents              []struct {
				Key string `xml:"Key"`
			} `xml:"Contents"`
		}
		if xml.Unmarshal(body, &result) != nil {
			return nil, fmt.Errorf("cloud listing unreadable")
		}
		for _, c := range result.Contents {
			keys[c.Key] = true
		}
		if !result.IsTruncated {
			return keys, nil
		}
		if result.NextContinuationToken == "" || result.NextContinuationToken == token {
			return nil, fmt.Errorf("cloud listing did not advance")
		}
		token = result.NextContinuationToken
	}
	return nil, fmt.Errorf("cloud listing exceeded %d pages", cloudListMaxPages)
}

// emptyRequest sends one signed request without a body and returns its status.
func (r *R2) emptyRequest(ctx context.Context, method, key string) (int, error) {
	response, err := r.signedRequest(ctx, method, key, nil)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	io.Copy(io.Discard, io.LimitReader(response.Body, 64<<10))
	return response.StatusCode, nil
}

// signedRequest sends one signed request without a body to key in the bucket,
// or to the bucket itself when key is empty. The caller closes the body.
func (r *R2) signedRequest(ctx context.Context, method, key string, query url.Values) (*http.Response, error) {
	if !r.Enabled() {
		return nil, ErrCloudDisabled
	}
	u := *r.endpoint
	u.Path = "/" + r.config.Bucket
	if key != "" {
		u.Path += "/" + key
	}
	u.RawPath = ""
	u.RawQuery = query.Encode()
	req, err := http.NewRequestWithContext(ctx, method, u.String(), nil)
	if err != nil {
		return nil, err
	}
	empty := sha256.Sum256(nil)
	payloadHash := hex.EncodeToString(empty[:])
	stamp := time.Now().UTC()
	req.Header.Set("x-amz-date", stamp.Format("20060102T150405Z"))
	req.Header.Set("x-amz-content-sha256", payloadHash)
	signR2(req, r.config.AccessKey, r.config.SecretKey, payloadHash, stamp)
	response, err := r.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("cloud transport failed")
	}
	return response, nil
}

// target identifies the bucket without credentials, so a changed endpoint or
// bucket starts a fresh upload record instead of trusting the old one.
func (r *R2) target() string {
	h := sha256.Sum256([]byte(r.endpoint.String() + "\n" + r.config.Bucket))
	return hex.EncodeToString(h[:])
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
