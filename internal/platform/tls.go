package platform

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

type TLSMaterial struct {
	CertificateFile     string `json:"certificateFile"`
	PrivateKeyFile      string `json:"privateKeyFile"`
	RootCertificateFile string `json:"rootCertificateFile"`
	CAPrivateBlobKey    string `json:"caPrivateBlobKey"`
	Fingerprint         string `json:"fingerprint"`
	NotAfter            string `json:"notAfter"`
}

func ProvisionTLS(v *Vault, lanOrigin string, extraSANs []string) (TLSMaterial, error) {
	return issueTLS(v, "", lanOrigin, extraSANs, false)
}

// RenewTLS replaces only leaf material using the same encrypted clinic CA.
// The caller must hold the instance lock and stop the serving process first.
func RenewTLS(v *Vault, caBlobKey, lanOrigin string, extraSANs []string) (TLSMaterial, error) {
	if caBlobKey == "" {
		return TLSMaterial{}, fmt.Errorf("existing encrypted CA reference required")
	}
	return issueTLS(v, caBlobKey, lanOrigin, extraSANs, true)
}

// RestoreTLS recreates missing TLS files from the restored DB's CA reference.
func RestoreTLS(v *Vault, caBlobKey, lanOrigin string, extraSANs []string) (TLSMaterial, error) {
	if caBlobKey == "" {
		return TLSMaterial{}, fmt.Errorf("restored encrypted CA reference required")
	}
	return issueTLS(v, caBlobKey, lanOrigin, extraSANs, false)
}

// ValidateTLS confirms that published TLS material belongs to the database's
// encrypted clinic CA and is currently usable for the configured LAN origin.
// It is read-only so setup can reconcile an interrupted provisioning step.
func ValidateTLS(v *Vault, origin, expectedBlobKey string) error {
	if v == nil || !validBlobKey(expectedBlobKey) {
		return fmt.Errorf("TLS validation requires the database clinic CA reference")
	}
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		return fmt.Errorf("LAN HTTPS origin is required for TLS validation")
	}
	dir := filepath.Join(v.StateDir(), "tls")
	statePath := filepath.Join(dir, "state.json")
	if err = rejectSymlink(statePath); err != nil {
		return err
	}
	raw, err := os.ReadFile(statePath)
	if err != nil {
		return err
	}
	var material TLSMaterial
	if json.Unmarshal(raw, &material) != nil || material.CAPrivateBlobKey != expectedBlobKey {
		return fmt.Errorf("TLS state does not match the database clinic CA reference")
	}
	for _, item := range []struct{ path, name string }{{material.CertificateFile, "server.crt"}, {material.PrivateKeyFile, "server.key"}, {material.RootCertificateFile, "root-ca.crt"}} {
		if filepath.Clean(item.path) != filepath.Join(dir, item.name) {
			return fmt.Errorf("TLS state material must remain inside the protected state directory/tls")
		}
		if err = rejectSymlink(item.path); err != nil {
			return err
		}
	}
	bundleRaw, err := v.Get(expectedBlobKey)
	if err != nil {
		return err
	}
	var bundle tlsCABundle
	if json.Unmarshal(bundleRaw, &bundle) != nil || bundle.Version != 1 {
		return fmt.Errorf("invalid recoverable CA bundle")
	}
	rootRaw, err := os.ReadFile(material.RootCertificateFile)
	if err != nil {
		return err
	}
	rootPEM, rest := pem.Decode(rootRaw)
	if rootPEM == nil || rootPEM.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 || !bytes.Equal(rootPEM.Bytes, bundle.CertificateDER) {
		return fmt.Errorf("TLS root does not match the encrypted clinic CA")
	}
	root, err := x509.ParseCertificate(bundle.CertificateDER)
	if err != nil || !root.IsCA || root.CheckSignatureFrom(root) != nil {
		return fmt.Errorf("invalid clinic CA certificate")
	}
	private, err := x509.ParsePKCS8PrivateKey(bundle.PrivateDER)
	if err != nil {
		return fmt.Errorf("invalid clinic CA private key")
	}
	key, keyOK := private.(*ecdsa.PrivateKey)
	public, publicOK := root.PublicKey.(*ecdsa.PublicKey)
	if !keyOK || !publicOK || !public.Equal(&key.PublicKey) {
		return fmt.Errorf("clinic CA certificate and key do not match")
	}
	fingerprint := sha256.Sum256(bundle.CertificateDER)
	if material.Fingerprint != hex.EncodeToString(fingerprint[:]) {
		return fmt.Errorf("TLS root fingerprint does not match the encrypted clinic CA")
	}
	return VerifyTLSMaterial(material, u.Hostname())
}

// ResumeFreshTLS reconciles TLS files from an interrupted fresh setup. The
// caller must hold the instance lock, prove that no installation/staff/recovery
// authority exists, and require OS administrator authorization in production.
func ResumeFreshTLS(v *Vault, origin string, extraSANs []string) (TLSMaterial, error) {
	if v == nil {
		return TLSMaterial{}, fmt.Errorf("encrypted vault required")
	}
	if _, _, _, err := tlsNames(origin, extraSANs); err != nil {
		return TLSMaterial{}, err
	}
	dir := filepath.Join(v.StateDir(), "tls")
	if err := rejectSymlink(dir); err != nil {
		return TLSMaterial{}, err
	}
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return ProvisionTLS(v, origin, extraSANs)
	}
	if err != nil {
		return TLSMaterial{}, err
	}
	allowed := map[string]bool{"root-ca.crt": true, "server.crt": true, "server.key": true, "state.json": true}
	for _, entry := range entries {
		if !allowed[entry.Name()] || entry.IsDir() || rejectSymlink(filepath.Join(dir, entry.Name())) != nil {
			return TLSMaterial{}, fmt.Errorf("TLS resume refuses unmanaged or reparse material")
		}
	}
	state, err := os.ReadFile(filepath.Join(dir, "state.json"))
	if err != nil && !os.IsNotExist(err) {
		return TLSMaterial{}, err
	}
	var material TLSMaterial
	if err == nil && json.Unmarshal(state, &material) == nil && ValidateTLS(v, origin, material.CAPrivateBlobKey) == nil {
		return material, nil
	}
	// Never remove a directory or anything outside these fixed, verified files.
	for _, name := range []string{"root-ca.crt", "server.crt", "server.key", "state.json"} {
		if err = os.Remove(filepath.Join(dir, name)); err != nil && !os.IsNotExist(err) {
			return TLSMaterial{}, err
		}
	}
	return ProvisionTLS(v, origin, extraSANs)
}

type tlsCABundle struct {
	Version        int    `json:"version"`
	PrivateDER     []byte `json:"privateDER"`
	CertificateDER []byte `json:"certificateDER"`
}

func issueTLS(v *Vault, caBlobKey, lanOrigin string, extraSANs []string, replace bool) (TLSMaterial, error) {
	var material TLSMaterial
	if v == nil {
		return material, fmt.Errorf("encrypted vault required")
	}
	hostname, dns, ips, err := tlsNames(lanOrigin, extraSANs)
	if err != nil {
		return material, err
	}
	dir := filepath.Join(v.StateDir(), "tls")
	if err = rejectSymlink(dir); err != nil {
		return material, err
	}
	if replace {
		raw, e := os.ReadFile(filepath.Join(dir, "state.json"))
		var previous TLSMaterial
		if e != nil || json.Unmarshal(raw, &previous) != nil || previous.CAPrivateBlobKey != caBlobKey {
			return material, fmt.Errorf("renewal must use the existing clinic CA reference")
		}
	}
	for _, name := range []string{"root-ca.crt", "server.crt", "server.key", "state.json"} {
		if err = rejectSymlink(filepath.Join(dir, name)); err != nil {
			return material, err
		}
		if _, err = os.Lstat(filepath.Join(dir, name)); !replace && !os.IsNotExist(err) {
			return material, fmt.Errorf("TLS material exists; explicit renewal is required")
		}
	}
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return material, err
	}
	leafKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return material, err
	}
	now := time.Now().UTC()
	serial := func() (*big.Int, error) { return rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128)) }
	caSerial, err := serial()
	if err != nil {
		return material, err
	}
	ca := &x509.Certificate{SerialNumber: caSerial, Subject: pkix.Name{CommonName: "PraxisRX private clinic root"}, NotBefore: now.Add(-5 * time.Minute), NotAfter: now.AddDate(10, 0, 0), IsCA: true, BasicConstraintsValid: true, MaxPathLenZero: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature}
	caDER, err := x509.CreateCertificate(rand.Reader, ca, ca, &caKey.PublicKey, caKey)
	if err != nil {
		return material, err
	}
	if caBlobKey != "" {
		raw, e := v.Get(caBlobKey)
		if e != nil {
			return material, e
		}
		var bundle tlsCABundle
		if json.Unmarshal(raw, &bundle) != nil || bundle.Version != 1 {
			return material, fmt.Errorf("invalid recoverable CA bundle")
		}
		key, e := x509.ParsePKCS8PrivateKey(bundle.PrivateDER)
		if e != nil {
			return material, fmt.Errorf("invalid CA private key")
		}
		var ok bool
		caKey, ok = key.(*ecdsa.PrivateKey)
		if !ok {
			return material, fmt.Errorf("unsupported CA private key")
		}
		ca, e = x509.ParseCertificate(bundle.CertificateDER)
		if e != nil || !ca.IsCA || now.Before(ca.NotBefore) || !now.Before(ca.NotAfter) {
			return material, fmt.Errorf("clinic CA expired or invalid; new trust provisioning required")
		}
		caDER = bundle.CertificateDER
		if e = ca.CheckSignatureFrom(ca); e != nil {
			return material, e
		}
		pub, ok := ca.PublicKey.(*ecdsa.PublicKey)
		if !ok || !pub.Equal(&caKey.PublicKey) {
			return material, fmt.Errorf("CA certificate and key do not match")
		}
	}
	leafSerial, err := serial()
	if err != nil {
		return material, err
	}
	leaf := &x509.Certificate{SerialNumber: leafSerial, Subject: pkix.Name{CommonName: hostname}, DNSNames: dns, IPAddresses: ips, NotBefore: now.Add(-5 * time.Minute), NotAfter: now.AddDate(1, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, BasicConstraintsValid: true}
	if leaf.NotAfter.After(ca.NotAfter) {
		leaf.NotAfter = ca.NotAfter
	}
	leafDER, err := x509.CreateCertificate(rand.Reader, leaf, ca, &leafKey.PublicKey, caKey)
	if err != nil {
		return material, err
	}
	caPrivate, err := x509.MarshalPKCS8PrivateKey(caKey)
	if err != nil {
		return material, err
	}
	caBlob := caBlobKey
	if caBlob == "" {
		bundle, _ := json.Marshal(tlsCABundle{Version: 1, PrivateDER: caPrivate, CertificateDER: caDER})
		caBlob, err = v.Put(bundle)
		if err != nil {
			return material, err
		}
	}
	leafPrivate, err := x509.MarshalPKCS8PrivateKey(leafKey)
	if err != nil {
		return material, err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return material, err
	}
	fingerprint := sha256.Sum256(caDER)
	material = TLSMaterial{CertificateFile: filepath.Join(dir, "server.crt"), PrivateKeyFile: filepath.Join(dir, "server.key"), RootCertificateFile: filepath.Join(dir, "root-ca.crt"), CAPrivateBlobKey: caBlob, Fingerprint: hex.EncodeToString(fingerprint[:]), NotAfter: leaf.NotAfter.Format(time.RFC3339)}
	state, _ := json.Marshal(material)
	files := []struct {
		name string
		b    []byte
	}{{"root-ca.crt", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: caDER})}, {"server.crt", append(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leafDER}), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: caDER})...)}, {"server.key", pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: leafPrivate})}, {"state.json", state}}
	if replace {
		entries, e := os.ReadDir(dir)
		if e != nil {
			return TLSMaterial{}, e
		}
		allowed := map[string]bool{"root-ca.crt": true, "server.crt": true, "server.key": true, "state.json": true}
		for _, entry := range entries {
			if !allowed[entry.Name()] || entry.IsDir() {
				return TLSMaterial{}, fmt.Errorf("TLS directory contains unmanaged files")
			}
		}
		stage, e := os.MkdirTemp(v.StateDir(), ".tls-renew-")
		if e != nil {
			return TLSMaterial{}, e
		}
		if !filepath.IsAbs(stage) || !within(v.StateDir(), stage) || !within(v.StateDir(), stage+".old") {
			return TLSMaterial{}, fmt.Errorf("TLS staging escaped protected data")
		}
		defer os.RemoveAll(stage) // fixed, freshly created directory inside protected data
		for _, file := range files {
			if e = exclusiveFile(filepath.Join(stage, file.name), file.b); e != nil {
				return TLSMaterial{}, e
			}
		}
		old := stage + ".old"
		if e = publishDirectoryExclusive(dir, old); e != nil {
			return TLSMaterial{}, e
		}
		if e = publishDirectoryExclusive(stage, dir); e != nil {
			publishDirectoryExclusive(old, dir)
			return TLSMaterial{}, e
		}
		os.RemoveAll(old) // only the validated four TLS files from the directory above
		return material, nil
	}
	created := []string{}
	for _, file := range files {
		path := filepath.Join(dir, file.name)
		if err = exclusiveFile(path, file.b); err != nil {
			for _, p := range created {
				os.Remove(p)
			}
			return TLSMaterial{}, err
		}
		created = append(created, path)
	}
	return material, nil
}
func tlsNames(origin string, extraSANs []string) (string, []string, []net.IP, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" || len(extraSANs) > 32 {
		return "", nil, nil, fmt.Errorf("LAN HTTPS origin and bounded SANs required")
	}
	names := append([]string{"localhost", u.Hostname()}, extraSANs...)
	ips := []net.IP{net.ParseIP("127.0.0.1"), net.ParseIP("::1")}
	dns := []string{}
	seen := map[string]bool{}
	for _, name := range names {
		if seen[name] {
			continue
		}
		seen[name] = true
		if ip := net.ParseIP(name); ip != nil {
			ips = append(ips, ip)
			continue
		}
		if len(name) > 253 || !regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$`).MatchString(name) {
			return "", nil, nil, fmt.Errorf("SAN must be a DNS hostname or literal IP")
		}
		dns = append(dns, name)
	}
	return u.Hostname(), dns, ips, nil
}

func VerifyTLSMaterial(m TLSMaterial, hostname string) error {
	pair, err := tls.LoadX509KeyPair(m.CertificateFile, m.PrivateKeyFile)
	if err != nil {
		return err
	}
	cert, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		return err
	}
	root, err := os.ReadFile(m.RootCertificateFile)
	if err != nil {
		return err
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(root) {
		return fmt.Errorf("invalid clinic root certificate")
	}
	_, err = cert.Verify(x509.VerifyOptions{DNSName: hostname, Roots: pool, CurrentTime: time.Now()})
	return err
}
func TLSStatus(path string) map[string]any {
	b, err := os.ReadFile(path)
	if err != nil {
		return map[string]any{"valid": false, "code": "certificate_unavailable"}
	}
	block, _ := pem.Decode(b)
	if block == nil {
		return map[string]any{"valid": false, "code": "certificate_invalid"}
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return map[string]any{"valid": false, "code": "certificate_invalid"}
	}
	now := time.Now()
	days := int(cert.NotAfter.Sub(now).Hours() / 24)
	return map[string]any{"valid": !now.Before(cert.NotBefore) && now.Before(cert.NotAfter), "notAfter": cert.NotAfter.UTC().Format(time.RFC3339), "daysRemaining": days, "renewalRequired": days <= 30}
}
