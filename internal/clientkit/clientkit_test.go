package clientkit

import (
	"archive/zip"
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"debug/pe"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"strings"
	"testing"
	"time"
)

func fixture(t *testing.T) (Manifest, []byte) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	cert := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Public clinic CA"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageCRLSign}
	der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(der)
	return Manifest{Version: 1, Origin: "https://PraxisRX:8443", HostIPv4: "192.168.1.20", PrefixLength: 24, RootSHA256: hex.EncodeToString(sum[:])}, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
}

func TestParseRejectsAmbiguousOrNonPublicSchema(t *testing.T) {
	m, _ := fixture(t)
	good, _ := json.Marshal(m)
	if parsed, err := Parse(good); err != nil || parsed != m {
		t.Fatalf("valid public manifest: %+v %v", parsed, err)
	}
	for _, bad := range []string{
		strings.Replace(string(good), `"version":1`, `"version":1,"version":1`, 1),
		strings.Replace(string(good), `"version":1`, `"version":1,"\u0076ersion":1`, 1),
		strings.Replace(string(good), `"version":1`, `"Version":1`, 1),
		strings.Replace(string(good), `"version":1`, `"version":1,"recovery_phrase":"secret"`, 1),
		strings.Replace(string(good), `"version":1,`, "", 1),
		strings.Replace(string(good), `"version":1`, `"version":null`, 1),
		strings.Replace(string(good), `"version":1`, `"version":1.0`, 1),
		string(good) + `{}`, `[]`, `null`, strings.Repeat(" ", 16385),
	} {
		if _, err := Parse([]byte(bad)); err == nil {
			t.Errorf("accepted malformed schema: %.160s", bad)
		}
	}
}

func TestValidateRejectsUnsafeAddressOrOrigin(t *testing.T) {
	good, root := fixture(t)
	if err := good.Validate(root); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Manifest){
		func(m *Manifest) { m.Version = 2 }, func(m *Manifest) { m.RootSHA256 = strings.Repeat("0", 64) },
		func(m *Manifest) { m.RootSHA256 = strings.ToUpper(m.RootSHA256) },
		func(m *Manifest) { m.HostIPv4 = "224.0.0.1" }, func(m *Manifest) { m.HostIPv4 = "127.0.0.1" },
		func(m *Manifest) { m.HostIPv4 = "192.168.001.20" }, func(m *Manifest) { m.HostIPv4 = "192.168.1.0" }, func(m *Manifest) { m.HostIPv4 = "192.168.1.255" },
		func(m *Manifest) { m.PrefixLength = 0 }, func(m *Manifest) { m.PrefixLength = 31 },
		func(m *Manifest) { m.Origin = "http://PraxisRX:8443" }, func(m *Manifest) { m.Origin = "https://PraxisRX:8443/" },
		func(m *Manifest) { m.Origin = "https://user@PraxisRX:8443" }, func(m *Manifest) { m.Origin = "https://PraxisRX:8443?token=secret" },
		func(m *Manifest) { m.Origin = "https://PraxisRX:8443#secret" }, func(m *Manifest) { m.Origin = "https://PraxisRX:0" },
		func(m *Manifest) { m.Origin = "https://PraxisRX:8443#" },
		func(m *Manifest) { m.Origin = "https://127.1:8443" },
		func(m *Manifest) { m.Origin = "https://2130706433:8443" },
		func(m *Manifest) { m.Origin = "https://0x7f000001:8443" },
		func(m *Manifest) { m.Origin = "https://localhost:8443" }, func(m *Manifest) { m.Origin = "https://192.168.1.21:8443" },
		func(m *Manifest) { m.Origin = "https://bad_host:8443" }, func(m *Manifest) { m.Origin = "https://-bad:8443" },
		func(m *Manifest) { m.Origin = "https://PraxisRX:8443\r\nsecret" },
	} {
		m := good
		change(&m)
		if err := m.Validate(root); err == nil {
			t.Errorf("accepted unsafe manifest: %+v", m)
		}
	}
	for _, origin := range []string{"https://clinic.example:8443", "https://192.168.1.20:8443"} {
		m := good
		m.Origin = origin
		if err := m.Validate(root); err != nil {
			t.Errorf("rejected safe origin: %v", err)
		}
	}
}

func TestValidateOnlyAcceptsExactPublicRootCA(t *testing.T) {
	m, root := fixture(t)
	for _, bad := range [][]byte{append(append([]byte{}, root...), []byte("PRIVATE SECRET")...), append(append([]byte{}, root...), root...), []byte("secret"), []byte("-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----\n"), append([]byte("secret\n"), root...), bytes.Repeat([]byte("x"), 65537)} {
		if err := m.Validate(bad); err == nil {
			t.Error("accepted non-public or oversized certificate")
		}
	}
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	for _, ca := range []bool{false, true} {
		cert := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{CommonName: "invalid"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: ca, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageDigitalSignature}
		der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
		if err != nil {
			t.Fatal(err)
		}
		sum := sha256.Sum256(der)
		m.RootSHA256 = hex.EncodeToString(sum[:])
		if err := m.Validate(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})); err == nil {
			t.Error("accepted leaf or CA without signing authority")
		}
	}
}

func TestRejectsSkippedPEMContentBeforePublicRoot(t *testing.T) {
	m, root := fixture(t)
	x86, x64 := executableFixture(t, "386"), executableFixture(t, "amd64")
	for name, prefix := range map[string]string{
		"malformed envelope with secret":      "-----BEGIN CERTIFICATE-----\n!invalid PEM body!\n-----END CERTIFICATE-----\nPRIVATE RECOVERY PHRASE\n",
		"unmatched envelope with private key": "-----BEGIN CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\nPRIVATE KEY MATERIAL\n-----END PRIVATE KEY-----\n",
	} {
		t.Run(name, func(t *testing.T) {
			malicious := append([]byte(prefix), root...)
			if err := m.Validate(malicious); err == nil {
				t.Error("accepted skipped sensitive PEM prefix")
			}
			if data, err := BuildPackage(m, malicious, x86, x64); err == nil {
				t.Errorf("published package from secret-bearing root (%d ZIP bytes)", len(data))
			}
		})
	}
}

func TestBuildPackagePublishesCanonicalPublicCertificateOnly(t *testing.T) {
	m, root := fixture(t)
	formattedRoot := append([]byte(" \r\n\t"), bytes.ReplaceAll(root, []byte("\n"), []byte("\r\n"))...)
	formattedRoot = append(formattedRoot, []byte("\r\n \t")...)
	data, err := BuildPackage(m, formattedRoot, executableFixture(t, "386"), executableFixture(t, "amd64"))
	if err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	for _, member := range z.File {
		if member.Name != "root-ca.crt" {
			continue
		}
		r, err := member.Open()
		if err != nil {
			t.Fatal(err)
		}
		published, err := io.ReadAll(r)
		r.Close()
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(published, root) {
			t.Fatal("package preserved raw input rather than canonical public DER encoding")
		}
		return
	}
	t.Fatal("public certificate absent")
}

func executableFixture(t *testing.T, arch string) []byte {
	t.Helper()
	b := bytes.NewBuffer(make([]byte, 128))
	data := b.Bytes()
	data[0] = 'M'
	data[1] = 'Z'
	binary.LittleEndian.PutUint32(data[60:64], 128)
	b.Write([]byte{'P', 'E', 0, 0})
	h := pe.FileHeader{Machine: pe.IMAGE_FILE_MACHINE_I386, NumberOfSections: 1, SizeOfOptionalHeader: 224, Characteristics: pe.IMAGE_FILE_EXECUTABLE_IMAGE}
	if arch == "amd64" {
		h.Machine = pe.IMAGE_FILE_MACHINE_AMD64
		h.SizeOfOptionalHeader = 240
	}
	if err := binary.Write(b, binary.LittleEndian, h); err != nil {
		t.Fatal(err)
	}
	if arch == "386" {
		binary.Write(b, binary.LittleEndian, pe.OptionalHeader32{Magic: 0x10b, AddressOfEntryPoint: 0x1000, SizeOfImage: 0x2000, Subsystem: 2, NumberOfRvaAndSizes: 16})
	} else {
		binary.Write(b, binary.LittleEndian, pe.OptionalHeader64{Magic: 0x20b, AddressOfEntryPoint: 0x1000, SizeOfImage: 0x2000, Subsystem: 2, NumberOfRvaAndSizes: 16})
	}
	binary.Write(b, binary.LittleEndian, pe.SectionHeader32{Name: [8]uint8{'.', 't', 'e', 'x', 't'}, VirtualSize: 16, VirtualAddress: 0x1000, SizeOfRawData: 16, PointerToRawData: uint32(b.Len() + 40), Characteristics: 0x60000020})
	b.Write(make([]byte, 16))
	return b.Bytes()
}

func TestBuildPackageContainsOnlyDeterministicPublicMembers(t *testing.T) {
	m, root := fixture(t)
	x86 := executableFixture(t, "386")
	x64 := executableFixture(t, "amd64")
	first, err := BuildPackage(m, root, x86, x64)
	if err != nil {
		t.Fatal(err)
	}
	again, err := BuildPackage(m, root, x86, x64)
	if err != nil || !bytes.Equal(first, again) {
		t.Fatal("package is not reproducible")
	}
	zr, err := zip.NewReader(bytes.NewReader(first), int64(len(first)))
	if err != nil {
		t.Fatal(err)
	}
	expected := []string{"manifest.json", "root-ca.crt", "PraxisRX-Client-Setup-windows-x86.exe", "PraxisRX-Client-Setup-windows-x64.exe", "README-ar.txt"}
	if len(zr.File) != len(expected) {
		t.Fatalf("unexpected members: %d", len(zr.File))
	}
	for i, f := range zr.File {
		if f.Name != expected[i] {
			t.Errorf("unexpected package member: %s", f.Name)
		}
		r, _ := f.Open()
		data, _ := io.ReadAll(r)
		r.Close()
		switch f.Name {
		case "manifest.json":
			parsed, err := Parse(data)
			if err != nil || parsed != m {
				t.Fatal("wrong manifest")
			}
		case "root-ca.crt":
			if !bytes.Equal(data, root) {
				t.Fatal("root differs")
			}
		case "README-ar.txt":
			if !bytes.Contains(data, []byte(m.Origin)) || !bytes.Contains(data, []byte(m.RootSHA256)) || !bytes.Contains(data, []byte("بصمة")) {
				t.Fatal("instructions omit host verification")
			}
		}
	}
	for _, pair := range [][2][]byte{{x64, x86}, {[]byte("secret"), x64}, {x86, nil}} {
		if _, err := BuildPackage(m, root, pair[0], pair[1]); err == nil {
			t.Error("accepted invalid executables")
		}
	}
	if _, err := BuildPackage(m, append(root, []byte("PRIVATE KEY")...), x86, x64); err == nil {
		t.Fatal("published secrets")
	}
}

func payloadFixture(t *testing.T, extra string, corrupt bool) []byte {
	t.Helper()
	x86 := executableFixture(t, "386")
	x64 := executableFixture(t, "amd64")
	h86 := sha256.Sum256(x86)
	h64 := sha256.Sum256(x64)
	meta := []byte(`{"version":1,"x86":{"architecture":"386","sha256":"` + hex.EncodeToString(h86[:]) + `"},"x64":{"architecture":"amd64","sha256":"` + hex.EncodeToString(h64[:]) + `"}}`)
	if corrupt {
		x86[len(x86)-1] ^= 1
	}
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for _, f := range []struct {
		name string
		data []byte
	}{{"client-executables.json", meta}, {"PraxisRX-Client-Setup-windows-x86.exe", x86}, {"PraxisRX-Client-Setup-windows-x64.exe", x64}} {
		w, _ := z.Create(f.name)
		w.Write(f.data)
	}
	if extra != "" {
		w, _ := z.Create(extra)
		w.Write([]byte("secret"))
	}
	z.Close()
	return b.Bytes()
}

func TestExecutablePayloadRejectsTamperingAndUnexpectedMembers(t *testing.T) {
	x86, x64, err := ParseExecutablePayload(payloadFixture(t, "", false))
	if err != nil || len(x86) == 0 || len(x64) == 0 {
		t.Fatalf("valid payload: %v", err)
	}
	for _, bad := range [][]byte{payloadFixture(t, "runtime.json", false), payloadFixture(t, "../key.pem", false), payloadFixture(t, "PraxisRX-Client-Setup-windows-x86.exe", false), payloadFixture(t, "", true), []byte("invalid")} {
		if _, _, err := ParseExecutablePayload(bad); err == nil {
			t.Fatal("accepted unsafe payload")
		}
	}
}

func TestValidatePermitsUsableNonPrivateClinicNetworks(t *testing.T) {
	good, root := fixture(t)
	for _, address := range []string{"100.64.1.20", "203.0.113.20"} {
		m := good
		m.HostIPv4 = address
		if err := m.Validate(root); err != nil {
			t.Errorf("usable clinic address %s: %v", address, err)
		}
	}
	for _, address := range []string{"0.0.0.20", "169.254.1.20", "240.0.0.20", "255.255.255.255"} {
		m := good
		m.HostIPv4 = address
		if err := m.Validate(root); err == nil {
			t.Errorf("accepted unusable clinic address %s", address)
		}
	}
}

func TestValidateAllowsExactExpiredRootForOfflineRemoval(t *testing.T) {
	m, _ := fixture(t)
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	cert := &x509.Certificate{SerialNumber: big.NewInt(3), Subject: pkix.Name{CommonName: "Expired public clinic CA"}, NotBefore: time.Now().Add(-48 * time.Hour), NotAfter: time.Now().Add(-24 * time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	der, err := x509.CreateCertificate(rand.Reader, cert, cert, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(der)
	m.RootSHA256 = hex.EncodeToString(sum[:])
	if err := m.Validate(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})); err != nil {
		t.Fatalf("offline exact-root removal must remain possible: %v", err)
	}
}
