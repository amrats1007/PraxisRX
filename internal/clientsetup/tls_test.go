package clientsetup

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"github.com/misktech/praxisrx/internal/clientkit"
	"math/big"
	"net"
	"testing"
	"time"
)

func tlsFixture(t *testing.T, name string) (clientkit.Manifest, []byte, tls.Certificate) {
	t.Helper()
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	der, e := x509.CreateCertificate(rand.Reader, ca, ca, &key.PublicKey, key)
	if e != nil {
		t.Fatal(e)
	}
	ca, e = x509.ParseCertificate(der)
	if e != nil {
		t.Fatal(e)
	}
	leafKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), NotBefore: ca.NotBefore, NotAfter: ca.NotAfter, DNSNames: []string{name}, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, KeyUsage: x509.KeyUsageDigitalSignature}
	leafDER, e := x509.CreateCertificate(rand.Reader, leaf, ca, &leafKey.PublicKey, key)
	if e != nil {
		t.Fatal(e)
	}
	sum := sha256.Sum256(der)
	m := clientkit.Manifest{Version: 1, Origin: "https://PraxisRx:8443", HostIPv4: "192.168.8.2", PrefixLength: 24, RootSHA256: hex.EncodeToString(sum[:])}
	return m, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), tls.Certificate{Certificate: [][]byte{leafDER}, PrivateKey: leafKey}
}
func TestTLSProbeUsesKitIPOriginHostnameAndOnlySuppliedCA(t *testing.T) {
	for _, name := range []string{"PraxisRx", "wrong.example"} {
		t.Run(name, func(t *testing.T) {
			m, root, cert := tlsFixture(t, name)
			dial := func(ctx context.Context, network, address string) (net.Conn, error) {
				if network != "tcp" || address != "192.168.8.2:8443" {
					t.Fatalf("unexpected dial %s %s", network, address)
				}
				a, b := net.Pipe()
				go func() {
					defer b.Close()
					s := tls.Server(b, &tls.Config{Certificates: []tls.Certificate{cert}})
					_ = s.HandshakeContext(ctx)
				}()
				return a, nil
			}
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			e := probeTLS(ctx, m, root, dial)
			if (name == "PraxisRx") != (e == nil) {
				t.Fatalf("name %s error %v", name, e)
			}
		})
	}
}
