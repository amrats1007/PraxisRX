package clientsetup

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"github.com/misktech/praxisrx/internal/clientkit"
	"math/big"
	"testing"
	"time"
)

func fixture(t *testing.T, expired bool) (clientkit.Manifest, []byte) {
	t.Helper()
	key, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if e != nil {
		t.Fatal(e)
	}
	end := time.Now().Add(time.Hour)
	if expired {
		end = time.Now().Add(-time.Hour)
	}
	cert := &x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: time.Now().Add(-24 * time.Hour), NotAfter: end, IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageCRLSign}
	der, e := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
	if e != nil {
		t.Fatal(e)
	}
	h := sha256.Sum256(der)
	return clientkit.Manifest{Version: 1, Origin: "https://PraxisRX:8443", HostIPv4: "192.168.8.2", PrefixLength: 24, RootSHA256: hex.EncodeToString(h[:])}, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
}
func TestOfflineReceiptAllowsExpiredExactCA(t *testing.T) {
	m, root := fixture(t, true)
	r := Receipt{Version: 1, Manifest: m, Root: root, Effects: BuildEffects(m, root, []byte("synthetic tool"))}
	b, _ := json.Marshal(r)
	if _, e := ParseReceipt(b); e != nil {
		t.Fatal(e)
	}
	r.Root = append(root, []byte("untrusted suffix")...)
	b, _ = json.Marshal(r)
	if _, e := ParseReceipt(b); e == nil {
		t.Fatal("invalid saved root accepted")
	}
}
func TestReceiptRejectsUnknownField(t *testing.T) {
	if _, e := ParseReceipt([]byte(`{"version":1,"arbitrary_path":"C:\\Windows"}`)); e == nil {
		t.Fatal("unknown receipt field accepted")
	}
}

func TestReceiptRejectsDuplicateOwnershipField(t *testing.T) {
	m, root := fixture(t, false)
	r := Receipt{Version: 1, Manifest: m, Root: root, Effects: BuildEffects(m, root, []byte("tool"))}
	b, _ := json.Marshal(r)
	b = bytes.Replace(b, []byte(`"owned":false`), []byte(`"owned":true,"owned":false`), 1)
	if _, e := ParseReceipt(b); e == nil {
		t.Fatal("duplicate ownership field accepted")
	}
}
