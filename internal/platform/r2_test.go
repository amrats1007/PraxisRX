package platform

import (
	"bytes"
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestEncryptedR2ConfigRealSignedPUTAndDisabledState(t *testing.T) {
	var called bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		if r.Method != "PUT" || !strings.HasPrefix(r.URL.Path, "/bucket/backups/") || !strings.HasPrefix(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256 Credential=test-access/") {
			t.Errorf("invalid signed request %s", r.URL.Path)
		}
		body, _ := io.ReadAll(r.Body)
		if !bytes.Equal(body, []byte("encrypted artifact")) {
			t.Error("upload changed bytes")
		}
		if r.Header.Get("x-amz-content-sha256") == "" {
			t.Error("unsigned payload")
		}
		w.WriteHeader(200)
	}))
	defer server.Close()
	v, err := OpenVault(t.TempDir(), true, true)
	if err != nil {
		t.Fatal(err)
	}
	configKey, err := ConfigureR2(v, R2Config{Enabled: true, Endpoint: server.URL, Bucket: "bucket", AccessKey: "test-access", SecretKey: "test-secret"})
	if err != nil {
		t.Fatal(err)
	}
	client, err := NewR2(v, configKey)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "test.enc")
	os.WriteFile(path, []byte("encrypted artifact"), 0600)
	if err = client.Upload(context.Background(), path); err != nil {
		t.Fatal(err)
	}
	if !called {
		t.Fatal("upload simulated")
	}
	disabled, err := NewR2(v, "")
	if err != nil {
		t.Fatal(err)
	}
	if err = disabled.Upload(context.Background(), path); err == nil {
		t.Fatal("disabled upload falsely succeeds")
	}
}
func TestSlowCloudUploadCannotBlockLocalSnapshot(t *testing.T) {
	entered := make(chan struct{})
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-entered:
		default:
			close(entered)
		}
		<-release
		w.WriteHeader(200)
	}))
	defer server.Close()
	defer close(release)
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(context.Background(), filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	b, err := NewBackup(core.New(db), v, dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.InitializeRecovery("slow cloud test passphrase"); err != nil {
		t.Fatal(err)
	}
	if _, err = b.Snapshot(context.Background()); err != nil {
		t.Fatal(err)
	}
	cfg, err := ConfigureR2(v, R2Config{Enabled: true, Endpoint: server.URL, Bucket: "bucket", AccessKey: "test-access", SecretKey: "test-secret"})
	if err != nil {
		t.Fatal(err)
	}
	r2, err := NewR2(v, cfg)
	if err != nil {
		t.Fatal(err)
	}
	go b.UploadR2(context.Background(), r2)
	<-entered
	done := make(chan error, 1)
	go func() { _, err := b.Snapshot(context.Background()); done <- err }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("cloud request holds local snapshot lock")
	}
}

func TestImmutableUploadHandleCannotPreventRetentionRemoval(t *testing.T) {
	path := filepath.Join(t.TempDir(), "immutable.enc")
	if err := os.WriteFile(path, []byte("encrypted artifact"), 0600); err != nil {
		t.Fatal(err)
	}
	f, err := openImmutableForUpload(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err = os.Remove(path); err != nil {
		t.Fatalf("upload handle blocks local retention: %v", err)
	}
	b, err := io.ReadAll(f)
	if err != nil || string(b) != "encrypted artifact" {
		t.Fatalf("immutable handle changed: %s %v", b, err)
	}
}
