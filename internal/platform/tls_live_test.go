package platform

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func liveTLSFixture(t *testing.T) (*Vault, TLSMaterial, *x509.Certificate) {
	t.Helper()
	v, err := OpenVault(t.TempDir(), true, true)
	if err != nil {
		t.Fatal(err)
	}
	m, err := ProvisionTLS(v, "https://clinic.lan:8443", []string{"192.168.1.50", "spare.clinic.lan"})
	if err != nil {
		t.Fatal(err)
	}
	pair, err := tls.LoadX509KeyPair(m.CertificateFile, m.PrivateKeyFile)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	return v, m, leaf
}

func liveTLSRevision(leaf *x509.Certificate) string {
	sum := sha256.Sum256(leaf.Raw)
	return hex.EncodeToString(sum[:])
}

func liveTLSBytes(t *testing.T, m TLSMaterial) map[string][]byte {
	t.Helper()
	result := map[string][]byte{}
	for _, path := range []string{m.CertificateFile, m.PrivateKeyFile, m.RootCertificateFile, filepath.Join(filepath.Dir(m.CertificateFile), "state.json")} {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		result[path] = b
	}
	return result
}

func liveTLSAssertBytes(t *testing.T, want map[string][]byte) {
	t.Helper()
	for path, old := range want {
		got, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(got, old) {
			t.Fatalf("changed retained TLS bytes %s: %v", filepath.Base(path), err)
		}
	}
}

func liveTLSRewriteLeaf(t *testing.T, v *Vault, m TLSMaterial, modify func(*x509.Certificate)) *x509.Certificate {
	t.Helper()
	raw, err := v.Get(m.CAPrivateBlobKey)
	if err != nil {
		t.Fatal(err)
	}
	var bundle tlsCABundle
	if err = json.Unmarshal(raw, &bundle); err != nil {
		t.Fatal(err)
	}
	ca, err := x509.ParseCertificate(bundle.CertificateDER)
	if err != nil {
		t.Fatal(err)
	}
	private, err := x509.ParsePKCS8PrivateKey(bundle.PrivateDER)
	if err != nil {
		t.Fatal(err)
	}
	pair, err := tls.LoadX509KeyPair(m.CertificateFile, m.PrivateKeyFile)
	if err != nil {
		t.Fatal(err)
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	modify(leaf)
	leaf.RawSubject = nil
	der, err := x509.CreateCertificate(rand.Reader, leaf, ca, &pair.PrivateKey.(*ecdsa.PrivateKey).PublicKey, private)
	if err != nil {
		t.Fatal(err)
	}
	cert := append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: bundle.CertificateDER})...)
	if err = os.WriteFile(m.CertificateFile, cert, 0600); err != nil {
		t.Fatal(err)
	}
	leaf, err = x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return leaf
}

func TestTLSLiveRenewalPreservesAuthorityKeyAndEverySAN(t *testing.T) {
	v, m, _ := liveTLSFixture(t)
	leaf := liveTLSRewriteLeaf(t, v, m, func(leaf *x509.Certificate) {
		leaf.Subject = pkix.Name{CommonName: "retained clinic identity", Organization: []string{"Clinic"}}
		leaf.EmailAddresses = []string{"clinic@example.test"}
		u, _ := url.Parse("spiffe://clinic.test/server")
		leaf.URIs = []*url.URL{u}
		leaf.KeyUsage |= x509.KeyUsageKeyEncipherment
	})
	before := liveTLSBytes(t, m)
	info, err := os.Stat(filepath.Dir(m.CertificateFile))
	if err != nil {
		t.Fatal(err)
	}
	renewal, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	liveTLSAssertBytes(t, before)
	pair := renewal.Certificate()
	renewed, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		t.Fatal(err)
	}
	if renewed.SerialNumber.Cmp(leaf.SerialNumber) == 0 || liveTLSRevision(renewed) == liveTLSRevision(leaf) {
		t.Fatal("renewal reused leaf identity")
	}
	if !reflect.DeepEqual(renewed.Subject, leaf.Subject) || !reflect.DeepEqual(renewed.DNSNames, leaf.DNSNames) || !reflect.DeepEqual(renewed.IPAddresses, leaf.IPAddresses) || !reflect.DeepEqual(renewed.EmailAddresses, leaf.EmailAddresses) || !reflect.DeepEqual(renewed.URIs, leaf.URIs) || renewed.KeyUsage != leaf.KeyUsage {
		t.Fatal("renewal lost identity, SANs or leaf constraints")
	}
	if !bytes.Equal(renewed.RawSubjectPublicKeyInfo, leaf.RawSubjectPublicKeyInfo) || !bytes.Equal(pair.Certificate[1], mustLiveTLSRoot(t, m)) {
		t.Fatal("renewal changed key or trust")
	}
	if renewed.NotAfter.Before(time.Now().AddDate(0, 11, 0)) || renewed.NotAfter.After(time.Now().AddDate(1, 0, 1)) {
		t.Fatalf("unexpected renewed lifetime: %v", renewed.NotAfter)
	}
	if err = renewal.Publish(); err != nil {
		t.Fatal(err)
	}
	after, err := os.Stat(filepath.Dir(m.CertificateFile))
	if err != nil || !os.SameFile(info, after) {
		t.Fatal("TLS directory replaced")
	}
	for _, path := range []string{m.PrivateKeyFile, m.RootCertificateFile} {
		b, e := os.ReadFile(path)
		if e != nil || !bytes.Equal(b, before[path]) {
			t.Fatal("publication changed key or root")
		}
	}
	status := TLSStatus(m.CertificateFile)
	if status["revision"] != liveTLSRevision(renewed) || status["revision"] != renewal.Status()["revision"] {
		t.Fatalf("status did not use actual certificate: %+v", status)
	}
	var material TLSMaterial
	state, _ := os.ReadFile(filepath.Join(filepath.Dir(m.CertificateFile), "state.json"))
	if json.Unmarshal(state, &material) != nil || material.NotAfter != status["notAfter"] {
		t.Fatal("published metadata disagrees with leaf")
	}
	if err = VerifyTLSMaterial(m, "clinic.lan"); err != nil {
		t.Fatal(err)
	}
	if err = renewal.Rollback(); err != nil {
		t.Fatal(err)
	}
	liveTLSAssertBytes(t, before)
	entries, _ := os.ReadDir(filepath.Dir(m.CertificateFile))
	if len(entries) != 4 {
		t.Fatalf("renewal leaked pending files: %v", entries)
	}
}

func mustLiveTLSRoot(t *testing.T, m TLSMaterial) []byte {
	t.Helper()
	raw, err := os.ReadFile(m.RootCertificateFile)
	if err != nil {
		t.Fatal(err)
	}
	block, _ := pem.Decode(raw)
	return block.Bytes
}

func TestTLSLiveRenewalRejectsStaleRevisionWithoutMutation(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	before := liveTLSBytes(t, m)
	for _, revision := range []string{strings.Repeat("0", 64), "", strings.ToUpper(liveTLSRevision(leaf))} {
		if _, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", revision); !errors.Is(err, ErrTLSRenewalChanged) {
			t.Fatalf("stale revision %q accepted: %v", revision, err)
		}
	}
	liveTLSAssertBytes(t, before)
}

func TestTLSLiveRenewalAllowsExpiredLeaf(t *testing.T) {
	v, m, _ := liveTLSFixture(t)
	leaf := liveTLSRewriteLeaf(t, v, m, func(leaf *x509.Certificate) {
		leaf.NotBefore = time.Now().Add(-4 * time.Minute)
		leaf.NotAfter = time.Now().Add(-time.Minute)
	})
	if _, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf)); err != nil {
		t.Fatalf("expired leaf cannot renew: %v", err)
	}
}

func TestTLSLiveRenewalBoundsLifetimeToValidCAAndRefusesExpiredCA(t *testing.T) {
	for _, lifetime := range []time.Duration{48 * time.Hour, -time.Hour} {
		t.Run(lifetime.String(), func(t *testing.T) {
			v, m, _ := liveTLSFixture(t)
			raw, err := v.Get(m.CAPrivateBlobKey)
			if err != nil {
				t.Fatal(err)
			}
			var bundle tlsCABundle
			if err = json.Unmarshal(raw, &bundle); err != nil {
				t.Fatal(err)
			}
			ca, err := x509.ParseCertificate(bundle.CertificateDER)
			if err != nil {
				t.Fatal(err)
			}
			key, err := x509.ParsePKCS8PrivateKey(bundle.PrivateDER)
			if err != nil {
				t.Fatal(err)
			}
			ca.NotAfter = time.Now().UTC().Add(lifetime).Truncate(time.Second)
			ca.NotBefore = time.Now().UTC().Add(-48 * time.Hour)
			bundle.CertificateDER, err = x509.CreateCertificate(rand.Reader, ca, ca, &key.(*ecdsa.PrivateKey).PublicKey, key)
			if err != nil {
				t.Fatal(err)
			}
			raw, _ = json.Marshal(bundle)
			m.CAPrivateBlobKey, err = v.Put(raw)
			if err != nil {
				t.Fatal(err)
			}
			sum := sha256.Sum256(bundle.CertificateDER)
			m.Fingerprint = hex.EncodeToString(sum[:])
			root := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: bundle.CertificateDER})
			if err = os.WriteFile(m.RootCertificateFile, root, 0600); err != nil {
				t.Fatal(err)
			}
			leaf := liveTLSRewriteLeaf(t, v, m, func(leaf *x509.Certificate) { leaf.AuthorityKeyId = nil })
			state, _ := json.Marshal(m)
			if err = os.WriteFile(filepath.Join(filepath.Dir(m.CertificateFile), "state.json"), state, 0600); err != nil {
				t.Fatal(err)
			}
			renewal, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
			if lifetime < 0 {
				if !errors.Is(err, ErrTLSRenewalInvalidAuthority) {
					t.Fatalf("expired CA accepted: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			pair := renewal.Certificate()
			renewed, err := x509.ParseCertificate(pair.Certificate[0])
			if err != nil || !renewed.NotAfter.Equal(ca.NotAfter) {
				t.Fatalf("leaf exceeded remaining CA lifetime: %v %v", renewed, err)
			}
		})
	}
}

func TestTLSLiveRenewalRejectsChangedFilesAndUnmanagedInventory(t *testing.T) {
	for _, scenario := range []string{"certificate", "key", "root", "metadata", "unmanaged"} {
		t.Run(scenario, func(t *testing.T) {
			v, m, leaf := liveTLSFixture(t)
			r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
			if err != nil {
				t.Fatal(err)
			}
			paths := map[string]string{"certificate": m.CertificateFile, "key": m.PrivateKeyFile, "root": m.RootCertificateFile, "metadata": filepath.Join(filepath.Dir(m.CertificateFile), "state.json"), "unmanaged": filepath.Join(filepath.Dir(m.CertificateFile), "foreign.txt")}
			if err = os.WriteFile(paths[scenario], []byte("external mutation"), 0600); err != nil {
				t.Fatal(err)
			}
			changed := liveTLSBytes(t, m)
			if err = r.Publish(); err == nil {
				t.Fatal("publication accepted changed files")
			}
			liveTLSAssertBytes(t, changed)
		})
	}
}

func TestTLSLiveRenewalRollbackRefusesNewerPublication(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	first, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	if err = first.Publish(); err != nil {
		t.Fatal(err)
	}
	second, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", first.Status()["revision"].(string))
	if err != nil {
		t.Fatal(err)
	}
	if err = second.Publish(); err != nil {
		t.Fatal(err)
	}
	before := liveTLSBytes(t, m)
	if err = first.Rollback(); !errors.Is(err, ErrTLSRenewalChanged) {
		t.Fatalf("rollback overwrote newer material: %v", err)
	}
	liveTLSAssertBytes(t, before)
}

func TestTLSLiveRenewalRejectsInvalidAuthorityAndPaths(t *testing.T) {
	for _, scenario := range []string{"wrong authority", "wrong origin", "foreign file", "outside state"} {
		t.Run(scenario, func(t *testing.T) {
			v, m, leaf := liveTLSFixture(t)
			key, origin := m.CAPrivateBlobKey, "https://clinic.lan:8443"
			switch scenario {
			case "wrong authority":
				key = "00000000-0000-4000-8000-000000000000"
			case "wrong origin":
				origin = "https://foreign.lan:8443"
			case "foreign file":
				os.WriteFile(filepath.Join(filepath.Dir(m.CertificateFile), "foreign.txt"), []byte("retained"), 0600)
			case "outside state":
				statePath := filepath.Join(filepath.Dir(m.CertificateFile), "state.json")
				m.CertificateFile = filepath.Join(t.TempDir(), "server.crt")
				b, _ := json.Marshal(m)
				os.WriteFile(statePath, b, 0600)
			}
			if _, err := PrepareTLSRenewal(v, key, origin, liveTLSRevision(leaf)); !errors.Is(err, ErrTLSRenewalInvalidAuthority) {
				t.Fatalf("invalid authority accepted: %v", err)
			}
		})
	}
}

func TestTLSLiveRenewalCleansOwnedInterruptedPendingFiles(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	for _, suffix := range []string{"crt", "state"} {
		path := filepath.Join(filepath.Dir(m.CertificateFile), ".tls-renew-0123456789abcdef0123456789abcdef."+suffix+".pending")
		if err := os.WriteFile(path, []byte("interrupted public staging"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	if err = r.Publish(); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(filepath.Dir(m.CertificateFile))
	if len(entries) != 4 {
		t.Fatalf("interrupted owned stages not cleaned: %v", entries)
	}
}

func TestTLSLiveInterruptedPendingDoesNotBlockOfflineRenewal(t *testing.T) {
	v, m, _ := liveTLSFixture(t)
	path := filepath.Join(filepath.Dir(m.CertificateFile), ".tls-renew-0123456789abcdef0123456789abcdef.crt.pending")
	if err := os.WriteFile(path, []byte("interrupted public certificate stage"), 0600); err != nil {
		t.Fatal(err)
	}
	renewed, err := RenewTLS(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatalf("owned interrupted live stage blocked offline fallback: %v", err)
	}
	if renewed.Fingerprint != m.Fingerprint {
		t.Fatal("offline fallback changed clinic trust")
	}
	entries, _ := os.ReadDir(filepath.Dir(m.CertificateFile))
	if len(entries) != 4 {
		t.Fatalf("offline fallback retained interrupted stages: %v", entries)
	}
}

func TestTLSLiveProviderServesCachedCertificateAndActivatesNewHandshakes(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	provider, err := NewTLSCertificateProvider(m.CertificateFile, m.PrivateKeyFile)
	if err != nil {
		t.Fatal(err)
	}
	renewal, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	rootPEM, _ := os.ReadFile(m.RootCertificateFile)
	roots.AppendCertsFromPEM(rootPEM)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	done := make(chan error, 2)
	go func() {
		for i := 0; i < 2; i++ {
			conn, e := listener.Accept()
			if e != nil {
				done <- e
				return
			}
			server := tls.Server(conn, &tls.Config{MinVersion: tls.VersionTLS12, GetCertificate: provider.GetCertificate})
			e = server.Handshake()
			server.Close()
			done <- e
		}
	}()
	connect := func() string {
		t.Helper()
		conn, e := tls.DialWithDialer(&net.Dialer{Timeout: 5 * time.Second}, "tcp", listener.Addr().String(), &tls.Config{RootCAs: roots, ServerName: "clinic.lan", MinVersion: tls.VersionTLS12})
		if e != nil {
			t.Fatal(e)
		}
		got := liveTLSRevision(conn.ConnectionState().PeerCertificates[0])
		conn.Close()
		if e = <-done; e != nil {
			t.Fatal(e)
		}
		return got
	}
	if err = os.Rename(m.CertificateFile, m.CertificateFile+".removed"); err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(m.PrivateKeyFile, m.PrivateKeyFile+".removed"); err != nil {
		t.Fatal(err)
	}
	if got := connect(); got != liveTLSRevision(leaf) {
		t.Fatal("initial handshake served wrong leaf")
	}
	if provider.Status()["revision"] != liveTLSRevision(leaf) {
		t.Fatal("provider status did not report cached active leaf")
	}
	provider.Activate(renewal.Certificate())
	if got := connect(); got != renewal.Status()["revision"] {
		t.Fatal("new handshake did not activate renewed leaf")
	}
	if provider.Status()["revision"] != renewal.Status()["revision"] {
		t.Fatal("provider status did not report newly active leaf")
	}
}
