package platform

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"sync/atomic"
	"time"
)

var (
	ErrTLSRenewalChanged          = errors.New("TLS renewal material changed")
	ErrTLSRenewalInvalidAuthority = errors.New("TLS renewal authority unavailable")
	ErrTLSRenewalPublication      = errors.New("TLS renewal publication failed")
)

var tlsRenewalRevisionPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)
var tlsRenewalPendingPattern = regexp.MustCompile(`^\.tls-renew-[0-9a-f]{32}\.(?:crt|state)\.pending$`)

var tlsManagedNames = []string{"server.crt", "server.key", "root-ca.crt", "state.json"}

// TLSCertificateProvider serves one complete cached keypair. Disk publication
// and command commit happen before Activate; a handshake never reads TLS files.
type TLSCertificateProvider struct {
	current atomic.Pointer[tls.Certificate]
}

func NewTLSCertificateProvider(certFile, keyFile string) (*TLSCertificateProvider, error) {
	cert, _, err := readTLSManagedFile(certFile)
	if err != nil {
		return nil, err
	}
	key, _, err := readTLSManagedFile(keyFile)
	if err != nil {
		return nil, err
	}
	pair, err := tls.X509KeyPair(cert, key)
	if err != nil {
		return nil, err
	}
	pair.Leaf, err = x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, err
	}
	provider := &TLSCertificateProvider{}
	provider.Activate(pair)
	return provider, nil
}

func (p *TLSCertificateProvider) GetCertificate(*tls.ClientHelloInfo) (*tls.Certificate, error) {
	pair := p.current.Load()
	if pair == nil {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	return pair, nil
}

// Activate accepts only a complete keypair already validated by the caller.
func (p *TLSCertificateProvider) Activate(pair tls.Certificate) { p.current.Store(&pair) }

func (p *TLSCertificateProvider) Status() map[string]any {
	pair := p.current.Load()
	if pair == nil || pair.Leaf == nil {
		return map[string]any{"valid": false, "code": "certificate_unavailable"}
	}
	return tlsLeafStatus(pair.Leaf)
}

type tlsRenewalFile struct {
	raw  []byte
	info os.FileInfo
}

// TLSRenewal retains the exact old managed bytes for conditional rollback.
// It never replaces the administrator-owned TLS directory, CA or private key.
type TLSRenewal struct {
	mu             sync.Mutex
	dir            string
	dirInfo        os.FileInfo
	before         map[string]tlsRenewalFile
	pair           tls.Certificate
	certificatePEM []byte
	metadata       []byte
	published      bool
	vault          *Vault
	intent         []byte
}

func PrepareTLSRenewal(v *Vault, caBlobKey, origin, expectedRevision string) (*TLSRenewal, error) {
	if !tlsRenewalRevisionPattern.MatchString(expectedRevision) {
		return nil, ErrTLSRenewalChanged
	}
	if v == nil || !validBlobKey(caBlobKey) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	dir := filepath.Join(v.StateDir(), "tls")
	closePins, err := pinTLSRenewalDirectory(dir)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	defer closePins()
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	before, err := snapshotTLSManagedFiles(dir)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	if _, err = os.Lstat(filepath.Join(dir, "renewal.json")); !os.IsNotExist(err) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	var material TLSMaterial
	if json.Unmarshal(before["state.json"].raw, &material) != nil || material.CAPrivateBlobKey != caBlobKey || material.CertificateFile != filepath.Join(dir, "server.crt") || material.PrivateKeyFile != filepath.Join(dir, "server.key") || material.RootCertificateFile != filepath.Join(dir, "root-ca.crt") {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	if !validTLSPublicCertificatePEM(before["server.crt"].raw) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	pair, err := tls.X509KeyPair(before["server.crt"].raw, before["server.key"].raw)
	if err != nil || len(pair.Certificate) != 2 {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	if certificateRevision(leaf) != expectedRevision {
		return nil, ErrTLSRenewalChanged
	}
	bundleRaw, err := v.Get(caBlobKey)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	var bundle tlsCABundle
	if json.Unmarshal(bundleRaw, &bundle) != nil || bundle.Version != 1 {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	rootBlock, rest := pem.Decode(before["root-ca.crt"].raw)
	if rootBlock == nil || rootBlock.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 || !bytes.Equal(rootBlock.Bytes, bundle.CertificateDER) || !bytes.Equal(pair.Certificate[1], bundle.CertificateDER) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	ca, err := x509.ParseCertificate(bundle.CertificateDER)
	now := time.Now().UTC()
	if err != nil || !ca.IsCA || !ca.BasicConstraintsValid || now.Before(ca.NotBefore) || !now.Before(ca.NotAfter) || ca.CheckSignatureFrom(ca) != nil {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	private, err := x509.ParsePKCS8PrivateKey(bundle.PrivateDER)
	if err != nil {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	caKey, keyOK := private.(*ecdsa.PrivateKey)
	public, publicOK := ca.PublicKey.(*ecdsa.PublicKey)
	if !keyOK || !publicOK || !public.Equal(&caKey.PublicKey) || leaf.IsCA || !leaf.BasicConstraintsValid || leaf.CheckSignatureFrom(ca) != nil || now.Before(leaf.NotBefore) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	fingerprint := sha256.Sum256(bundle.CertificateDER)
	if material.Fingerprint != hex.EncodeToString(fingerprint[:]) {
		return nil, ErrTLSRenewalInvalidAuthority
	}
	roots := x509.NewCertPool()
	roots.AddCert(ca)
	verificationTime := now
	if !now.Before(leaf.NotAfter) {
		verificationTime = leaf.NotAfter.Add(-time.Nanosecond)
	}
	if _, err = leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: u.Hostname(), CurrentTime: verificationTime, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return nil, err
	}
	for serial.Sign() == 0 || serial.Cmp(leaf.SerialNumber) == 0 {
		serial, err = rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
		if err != nil {
			return nil, err
		}
	}
	template := *leaf
	template.SerialNumber = serial
	template.NotBefore = now.Add(-5 * time.Minute)
	if template.NotBefore.Before(ca.NotBefore) {
		template.NotBefore = ca.NotBefore
	}
	template.NotAfter = now.AddDate(1, 0, 0)
	if template.NotAfter.After(ca.NotAfter) {
		template.NotAfter = ca.NotAfter
	}
	// Preserve the complete SAN extension, including forms not decoded into
	// the standard DNS/IP/email/URI fields. Other constraints use parsed fields.
	template.ExtraExtensions = nil
	for _, extension := range leaf.Extensions {
		if extension.Id.Equal([]int{2, 5, 29, 17}) {
			template.ExtraExtensions = append(template.ExtraExtensions, extension)
		}
	}
	der, err := x509.CreateCertificate(rand.Reader, &template, ca, leaf.PublicKey, caKey)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	renewed, err := x509.ParseCertificate(der)
	if err != nil {
		return nil, err
	}
	if _, err = renewed.Verify(x509.VerifyOptions{Roots: roots, DNSName: u.Hostname(), CurrentTime: now, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrTLSRenewalInvalidAuthority, err)
	}
	certificatePEM := append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: bundle.CertificateDER})...)
	pair, err = tls.X509KeyPair(certificatePEM, before["server.key"].raw)
	if err != nil {
		return nil, err
	}
	pair.Leaf = renewed
	material.NotAfter = renewed.NotAfter.UTC().Format(time.RFC3339)
	metadata, err := json.Marshal(material)
	if err != nil {
		return nil, err
	}
	return &TLSRenewal{dir: dir, dirInfo: info, before: before, pair: pair, certificatePEM: certificatePEM, metadata: metadata, vault: v}, nil
}

func (r *TLSRenewal) Certificate() tls.Certificate { return r.pair }
func (r *TLSRenewal) Status() map[string]any       { return tlsLeafStatus(r.pair.Leaf) }

func (r *TLSRenewal) Publish() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.published {
		return nil
	}
	closePins, err := pinTLSRenewalDirectory(r.dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	defer closePins()
	if err = r.checkCurrent(false); err != nil {
		return err
	}
	if err = cleanupTLSRenewalPending(r.dir); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	if err = r.replaceManaged("server.crt", r.certificatePEM, func() error { return r.checkCurrent(false) }); err != nil {
		return err
	}
	if err = r.replaceManaged("state.json", r.metadata, func() error { return r.checkPartial(r.certificatePEM, r.before["state.json"].raw) }); err != nil {
		rollbackErr := r.replaceManaged("server.crt", r.before["server.crt"].raw, func() error { return r.checkPartial(r.certificatePEM, r.before["state.json"].raw) })
		if rollbackErr != nil {
			return errors.Join(err, rollbackErr)
		}
		return err
	}
	r.published = true
	return nil
}

// Rollback is a no-op until Publish completed. A newer or externally changed
// publication is never overwritten, including changes to key, root or state.
func (r *TLSRenewal) Rollback() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.published {
		return nil
	}
	closePins, err := pinTLSRenewalDirectory(r.dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	defer closePins()
	if err = r.checkCurrent(true); err != nil {
		return err
	}
	if err = r.replaceManaged("server.crt", r.before["server.crt"].raw, func() error { return r.checkCurrent(true) }); err != nil {
		return err
	}
	if err = r.replaceManaged("state.json", r.before["state.json"].raw, func() error { return r.checkPartial(r.before["server.crt"].raw, r.metadata) }); err != nil {
		// Keep the last complete publication intact if metadata cannot be
		// restored. The caller can retry rollback once a transient denial clears.
		compensateErr := r.replaceManaged("server.crt", r.certificatePEM, func() error { return r.checkPartial(r.before["server.crt"].raw, r.metadata) })
		if compensateErr != nil {
			return errors.Join(err, compensateErr)
		}
		return err
	}
	r.published = false
	return nil
}

func (r *TLSRenewal) checkCurrent(published bool) error {
	cert, state := r.before["server.crt"].raw, r.before["state.json"].raw
	if published {
		cert, state = r.certificatePEM, r.metadata
	}
	return r.checkPartial(cert, state)
}

func (r *TLSRenewal) checkPartial(cert, state []byte) error {
	info, err := os.Stat(r.dir)
	if err != nil || !os.SameFile(r.dirInfo, info) {
		return ErrTLSRenewalChanged
	}
	if len(r.intent) > 0 {
		raw, _, intentErr := readTLSManagedFile(filepath.Join(r.dir, "renewal.json"))
		if intentErr != nil || !bytes.Equal(raw, r.intent) {
			return ErrTLSRenewalChanged
		}
	}
	current, err := snapshotTLSManagedFiles(r.dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalChanged, err)
	}
	for _, name := range tlsManagedNames {
		want := r.before[name].raw
		if name == "server.crt" {
			want = cert
		}
		if name == "state.json" {
			want = state
		}
		if !bytes.Equal(current[name].raw, want) {
			return ErrTLSRenewalChanged
		}
		if name == "server.key" || name == "root-ca.crt" {
			if !os.SameFile(current[name].info, r.before[name].info) {
				return ErrTLSRenewalChanged
			}
		}
	}
	return nil
}

func snapshotTLSManagedFiles(dir string) (map[string]tlsRenewalFile, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		allowed := false
		for _, name := range tlsManagedNames {
			if entry.Name() == name {
				allowed = true
				break
			}
		}
		if !allowed && entry.Name() != "renewal.json" && !tlsRenewalPendingPattern.MatchString(entry.Name()) {
			return nil, ErrTLSRenewalInvalidAuthority
		}
		if entry.IsDir() {
			return nil, ErrTLSRenewalInvalidAuthority
		}
		if _, _, err = readTLSManagedFile(filepath.Join(dir, entry.Name())); err != nil {
			return nil, err
		}
	}
	result := make(map[string]tlsRenewalFile, len(tlsManagedNames))
	for _, name := range tlsManagedNames {
		raw, info, e := readTLSManagedFile(filepath.Join(dir, name))
		if e != nil {
			return nil, e
		}
		result[name] = tlsRenewalFile{raw: raw, info: info}
	}
	return result, nil
}

func readTLSManagedFile(path string) ([]byte, os.FileInfo, error) {
	if err := rejectSymlink(path); err != nil {
		return nil, nil, err
	}
	file, err := openTLSRegularFile(path)
	if err != nil {
		return nil, nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return nil, nil, ErrTLSRenewalInvalidAuthority
	}
	raw, err := io.ReadAll(io.LimitReader(file, (1<<20)+1))
	if err != nil || len(raw) > 1<<20 {
		return nil, nil, ErrTLSRenewalInvalidAuthority
	}
	after, err := os.Lstat(path)
	if err != nil || !os.SameFile(info, after) || info.Size() != int64(len(raw)) || !info.ModTime().Equal(after.ModTime()) {
		return nil, nil, ErrTLSRenewalChanged
	}
	return raw, info, nil
}

func cleanupTLSRenewalPending(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if !tlsRenewalPendingPattern.MatchString(entry.Name()) {
			continue
		}
		path := filepath.Join(dir, entry.Name())
		if _, _, err = readTLSManagedFile(path); err != nil {
			return err
		}
		if err = os.Remove(path); err != nil {
			return err
		}
	}
	return nil
}

func (r *TLSRenewal) replaceManaged(name string, raw []byte, check func() error) error {
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	kind := "crt"
	if name == "state.json" {
		kind = "state"
	}
	stage := filepath.Join(r.dir, ".tls-renew-"+hex.EncodeToString(id)+"."+kind+".pending")
	if err := exclusiveFile(stage, raw); err != nil {
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	defer os.Remove(stage)
	verify := func() error {
		if err := check(); err != nil {
			return err
		}
		got, _, err := readTLSManagedFile(stage)
		if err != nil || !bytes.Equal(got, raw) {
			return ErrTLSRenewalChanged
		}
		return nil
	}
	if err := replaceTLSFile(stage, filepath.Join(r.dir, name), verify); err != nil {
		if errors.Is(err, ErrTLSRenewalChanged) {
			return err
		}
		return fmt.Errorf("%w: %v", ErrTLSRenewalPublication, err)
	}
	return nil
}

func certificateRevision(cert *x509.Certificate) string {
	sum := sha256.Sum256(cert.Raw)
	return hex.EncodeToString(sum[:])
}

// Public recovery records must never copy ignored PEM blocks (including a
// misplaced private key) from the certificate file into the durable intent.
func validTLSPublicCertificatePEM(raw []byte) bool {
	for i := 0; i < 2; i++ {
		raw = bytes.TrimSpace(raw)
		if !bytes.HasPrefix(raw, []byte("-----BEGIN CERTIFICATE-----")) {
			return false
		}
		block, rest := pem.Decode(raw)
		if block == nil || block.Type != "CERTIFICATE" || len(block.Headers) != 0 {
			return false
		}
		raw = rest
	}
	return len(bytes.TrimSpace(raw)) == 0
}

func tlsLeafStatus(cert *x509.Certificate) map[string]any {
	now := time.Now()
	days := int(cert.NotAfter.Sub(now).Hours() / 24)
	return map[string]any{"valid": !now.Before(cert.NotBefore) && now.Before(cert.NotAfter), "notAfter": cert.NotAfter.UTC().Format(time.RFC3339), "daysRemaining": days, "renewalRequired": days <= 30, "revision": certificateRevision(cert)}
}
