package app

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

// These API tests use the registered authenticated router with a synthetic
// development vault. Global production storage/backup admission is covered by
// its own integration tests and cannot be established by a temporary fixture.
func certificateJSON(t *testing.T, a *App, c fileClient, method, path, key, body string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	w := httptest.NewRecorder()
	a.mux.ServeHTTP(w, r)
	return w
}

func TestCertificateRenewalStartupReconcilesInterruptedPublication(t *testing.T) {
	for _, committed := range []bool{false, true} {
		t.Run(map[bool]string{false: "uncommitted", true: "committed"}[committed], func(t *testing.T) {
			a, _, material := certificateFixture(t)
			oldRevision := certificateRevision(t, a)
			renewal, err := platform.PrepareTLSRenewal(a.Vault, material.CAPrivateBlobKey, a.Config.LANOrigin, oldRevision)
			if err != nil {
				t.Fatal(err)
			}
			if err = renewal.RecordIntent("certificate-admin", "interrupted"); err != nil {
				t.Fatal(err)
			}
			if err = renewal.Publish(); err != nil {
				t.Fatal(err)
			}
			newRevision := certificateRevision(t, a)
			if committed {
				execFixture(t, a, `INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('certificate-admin','interrupted','certificate.renew','server','synthetic',?,?)`, core.JSON(renewal.Status()), core.Now())
			}
			a.certificateProvider = nil // Simulate loading TLS after a process restart.
			config, err := a.TLSConfig()
			if err != nil {
				t.Fatal(err)
			}
			want := oldRevision
			if committed {
				want = newRevision
			}
			if certificateRevision(t, a) != want {
				t.Fatal("startup activated an uncommitted or discarded a committed renewal")
			}
			pair, err := config.GetCertificate(&tls.ClientHelloInfo{})
			if err != nil || !bytes.Equal(pair.Certificate[0], mustTLSCertificateDER(t, material)) {
				t.Fatal("startup TLS differs from reconciled disk certificate")
			}
			if recovery, err := platform.ReadTLSRenewalRecovery(a.Vault); err != nil || recovery != nil {
				t.Fatalf("resolved intent retained: %v", err)
			}
		})
	}
}

func mustTLSCertificateDER(t *testing.T, material platform.TLSMaterial) []byte {
	t.Helper()
	pair, err := tls.X509KeyPair(mustCertificateFile(t, material.CertificateFile), mustCertificateFile(t, material.PrivateKeyFile))
	if err != nil {
		t.Fatal(err)
	}
	return pair.Certificate[0]
}

func TestCertificateRenewalRetainedIntentReportsActiveAndReconcilesBeforeRetry(t *testing.T) {
	a, admin, material := certificateFixture(t)
	oldRevision := certificateRevision(t, a)
	interrupted, err := platform.PrepareTLSRenewal(a.Vault, material.CAPrivateBlobKey, a.Config.LANOrigin, oldRevision)
	if err != nil {
		t.Fatal(err)
	}
	if err = interrupted.RecordIntent("certificate-admin", "uncommitted"); err != nil {
		t.Fatal(err)
	}
	if err = interrupted.Publish(); err != nil {
		t.Fatal(err)
	}
	health := certificateJSON(t, a, admin, "GET", "/api/v1/staff/health", "", "")
	fileStatus(t, health, 200)
	if fileData(t, health)["certificate"].(map[string]any)["revision"] != oldRevision {
		t.Fatal("health displayed unpublished cached TLS state")
	}
	out := certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "retry-after-interruption", core.JSON(map[string]string{"expectedRevision": oldRevision}))
	fileStatus(t, out, 200)
	if fileData(t, out)["revision"] == oldRevision {
		t.Fatal("retry did not complete a new audited renewal")
	}
	if recovery, err := platform.ReadTLSRenewalRecovery(a.Vault); err != nil || recovery != nil {
		t.Fatalf("completed retry retained intent: %v", err)
	}
}

func TestCertificateRenewalConcurrentRequestsCannotIssueTwice(t *testing.T) {
	a, admin, _ := certificateFixture(t)
	body := core.JSON(map[string]string{"expectedRevision": certificateRevision(t, a)})
	results := make(chan *httptest.ResponseRecorder, 2)
	for _, key := range []string{"parallel-one", "parallel-two"} {
		go func(key string) {
			results <- certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", key, body)
		}(key)
	}
	counts := map[int]int{}
	for range 2 {
		counts[(<-results).Code]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatalf("concurrent renewals were not serialized: %#v", counts)
	}
	var audits int
	if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM audit WHERE action='certificate.renew'").Scan(&audits); err != nil || audits != 1 {
		t.Fatalf("audits=%d err=%v", audits, err)
	}
}

func certificateFixture(t *testing.T) (*App, fileClient, platform.TLSMaterial) {
	t.Helper()
	a := testApp(t)
	material, err := platform.ProvisionTLS(a.Vault, "https://PraxisRX:8443", []string{"clinic-pc", "192.168.10.7"})
	if err != nil {
		t.Fatal(err)
	}
	a.Config.CertificateFile, a.Config.PrivateKeyFile = material.CertificateFile, material.PrivateKeyFile
	a.Config.LANOrigin = "https://PraxisRX:8443"
	execFixture(t, a, "INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?)", material.CAPrivateBlobKey, core.Now())
	admin := fileActor(t, a, "certificate-admin", "staff", []string{"settings.manage", "settings.read"})
	a.Config.Development = false // Synthetic vault remains isolated; only HTTP capability mode changes.
	if _, err := a.TLSConfig(); err != nil {
		t.Fatal(err)
	}
	return a, admin, material
}

func certificateRevision(t *testing.T, a *App) string {
	t.Helper()
	status := platform.TLSStatus(a.Config.CertificateFile)
	revision, _ := status["revision"].(string)
	if len(revision) != 64 {
		t.Fatalf("missing leaf revision: %#v", status)
	}
	return revision
}

func TestCertificateRenewalCompletesAuditsAndReplaysWithoutReissuing(t *testing.T) {
	a, admin, material := certificateFixture(t)
	oldCert, _ := os.ReadFile(material.CertificateFile)
	oldKey, _ := os.ReadFile(material.PrivateKeyFile)
	oldRoot, _ := os.ReadFile(material.RootCertificateFile)
	oldRevision := certificateRevision(t, a)
	body := core.JSON(map[string]string{"expectedRevision": oldRevision})
	out := certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "renew-once", body)
	fileStatus(t, out, http.StatusOK)
	status := fileData(t, out)
	if status["revision"] == oldRevision || status["valid"] != true || status["renewalRequired"] != false {
		t.Fatalf("renewal did not report completed valid material: %#v", status)
	}
	newCert, _ := os.ReadFile(material.CertificateFile)
	newKey, _ := os.ReadFile(material.PrivateKeyFile)
	newRoot, _ := os.ReadFile(material.RootCertificateFile)
	if bytes.Equal(oldCert, newCert) || !bytes.Equal(oldKey, newKey) || !bytes.Equal(oldRoot, newRoot) {
		t.Fatal("certificate not replaced, or clinic key/trust changed")
	}
	config, err := a.TLSConfig()
	if err != nil {
		t.Fatal(err)
	}
	pair, err := config.GetCertificate(&tls.ClientHelloInfo{})
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil || leaf.VerifyHostname("192.168.10.7") != nil || leaf.VerifyHostname("clinic-pc") != nil {
		t.Fatalf("active certificate lost original addresses: %v", err)
	}
	replay := certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "renew-once", body)
	fileStatus(t, replay, http.StatusOK)
	if fileData(t, replay)["revision"] != status["revision"] || certificateRevision(t, a) != status["revision"] {
		t.Fatal("idempotent retry issued another certificate")
	}
	fileStatus(t, certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "stale", body), http.StatusConflict)
	var count int
	if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM audit WHERE action='certificate.renew'").Scan(&count); err != nil || count != 1 {
		t.Fatalf("renewal audit count=%d err=%v", count, err)
	}
	if strings.Contains(out.Body.String(), "PRIVATE KEY") || strings.Contains(out.Body.String(), material.CAPrivateBlobKey) {
		t.Fatal("private material or authority reference leaked")
	}
}

func TestCertificateRenewalRejectsMissingAuthorityAndCSRF(t *testing.T) {
	a, admin, _ := certificateFixture(t)
	reader := fileActor(t, a, "certificate-reader", "staff", []string{"settings.read"})
	body := core.JSON(map[string]string{"expectedRevision": certificateRevision(t, a)})
	for _, c := range []fileClient{{}, reader} {
		want := http.StatusForbidden
		if c.cookie == nil {
			want = http.StatusUnauthorized
		}
		fileStatus(t, certificateJSON(t, a, c, "POST", "/api/v1/staff/health/certificate/renew", "denied", body), want)
	}
	invalid := admin
	invalid.csrf = "invalid-token"
	fileStatus(t, certificateJSON(t, a, invalid, "POST", "/api/v1/staff/health/certificate/renew", "csrf", body), http.StatusForbidden)
	fileStatus(t, certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "", body), http.StatusBadRequest)
	fileStatus(t, certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "bad-revision", `{"expectedRevision":"invalid","path":"C:/arbitrary"}`), http.StatusBadRequest)
}

func TestCertificateRenewalCapabilityTracksAuthorityAndDevelopment(t *testing.T) {
	a, admin, _ := certificateFixture(t)
	out := certificateJSON(t, a, admin, "GET", "/api/v1/staff/health", "", "")
	fileStatus(t, out, 200)
	if fileData(t, out)["certificate"].(map[string]any)["renewalAllowed"] != true {
		t.Fatal("authorized running TLS instance did not expose renewal")
	}
	a.Config.Development = true
	out = certificateJSON(t, a, admin, "GET", "/api/v1/staff/health", "", "")
	fileStatus(t, out, 200)
	if fileData(t, out)["certificate"].(map[string]any)["renewalAllowed"] != false {
		t.Fatal("development instance advertised production renewal")
	}
	body := core.JSON(map[string]string{"expectedRevision": certificateRevision(t, a)})
	fileStatus(t, certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "development", body), http.StatusConflict)
}

func TestCertificateRenewalAuditFailureRestoresDiskAndActiveCertificate(t *testing.T) {
	a, admin, material := certificateFixture(t)
	oldCert, _ := os.ReadFile(material.CertificateFile)
	oldRevision := certificateRevision(t, a)
	execFixture(t, a, `CREATE TRIGGER fail_certificate_audit BEFORE INSERT ON audit WHEN NEW.action='certificate.renew' BEGIN SELECT RAISE(FAIL, 'synthetic audit failure'); END`)
	out := certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "audit-failure", core.JSON(map[string]string{"expectedRevision": oldRevision}))
	fileStatus(t, out, http.StatusInternalServerError)
	after, _ := os.ReadFile(material.CertificateFile)
	if !bytes.Equal(after, oldCert) {
		t.Fatal("unaudited certificate persisted")
	}
	config, err := a.TLSConfig()
	if err != nil {
		t.Fatal(err)
	}
	pair, err := config.GetCertificate(&tls.ClientHelloInfo{})
	if err != nil {
		t.Fatal(err)
	}
	diskPair, err := tls.X509KeyPair(oldCert, mustCertificateFile(t, material.PrivateKeyFile))
	if err != nil || !bytes.Equal(pair.Certificate[0], diskPair.Certificate[0]) {
		t.Fatal("failed command changed active TLS")
	}
	var count int
	a.Engine.DB.QueryRow("SELECT COUNT(*) FROM commands WHERE action='certificate.renew'").Scan(&count)
	if count != 0 {
		t.Fatal("failed renewal left a successful command receipt")
	}
}

func mustCertificateFile(t *testing.T, path string) []byte {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestCertificateRenewalResponseCanBeDecodedWithoutPrivateAuthority(t *testing.T) {
	a, admin, _ := certificateFixture(t)
	out := certificateJSON(t, a, admin, "POST", "/api/v1/staff/health/certificate/renew", "response", core.JSON(map[string]string{"expectedRevision": certificateRevision(t, a)}))
	fileStatus(t, out, 200)
	var decoded map[string]any
	if err := json.Unmarshal(out.Body.Bytes(), &decoded); err != nil {
		t.Fatal(err)
	}
	if out.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("renewal response may be cached")
	}
	if certificateRevision(t, a) != decoded["data"].(map[string]any)["revision"] {
		t.Fatal("response is not the actual renewed certificate")
	}
}
