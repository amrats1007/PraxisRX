// Package clientkit handles public, host-specific clinic client kits.
package clientkit

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"crypto/x509"
	"debug/pe"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	ManifestName           = "manifest.json"
	RootCertificateName    = "root-ca.crt"
	ClientX86Name          = "PraxisRX-Client-Setup-windows-x86.exe"
	ClientX64Name          = "PraxisRX-Client-Setup-windows-x64.exe"
	InstructionsName       = "README-ar.txt"
	ExecutableManifestName = "client-executables.json"
	MaxManifestSize        = 16 * 1024
	MaxRootSize            = 64 * 1024
	MaxExecutableSize      = 64 * 1024 * 1024
)

type Manifest struct {
	Version      int    `json:"version"`
	Origin       string `json:"origin"`
	HostIPv4     string `json:"host_ipv4"`
	PrefixLength int    `json:"prefix_length"`
	RootSHA256   string `json:"root_sha256"`
}

// Parse accepts exactly the versioned public schema, with no unknown or duplicate
// keys (including escaped duplicates), nulls, missing fields or trailing values.
func Parse(data []byte) (Manifest, error) {
	var m Manifest
	fields, err := strictObject(data, MaxManifestSize, "version", "origin", "host_ipv4", "prefix_length", "root_sha256")
	if err != nil {
		return m, err
	}
	for key, target := range map[string]any{"version": &m.Version, "origin": &m.Origin, "host_ipv4": &m.HostIPv4, "prefix_length": &m.PrefixLength, "root_sha256": &m.RootSHA256} {
		if err := json.Unmarshal(fields[key], target); err != nil {
			return Manifest{}, fmt.Errorf("invalid %s: %w", key, err)
		}
	}
	return m, nil
}

func strictObject(data []byte, limit int, keys ...string) (map[string]json.RawMessage, error) {
	if len(data) == 0 || len(data) > limit {
		return nil, errors.New("public metadata size outside allowed bounds")
	}
	d := json.NewDecoder(bytes.NewReader(data))
	tok, err := d.Token()
	if err != nil || tok != json.Delim('{') {
		return nil, errors.New("public metadata must be a JSON object")
	}
	allowed := map[string]bool{}
	for _, key := range keys {
		allowed[key] = true
	}
	fields := map[string]json.RawMessage{}
	for d.More() {
		tok, err = d.Token()
		if err != nil {
			return nil, err
		}
		key, ok := tok.(string)
		if !ok || !allowed[key] {
			return nil, fmt.Errorf("unknown public metadata key: %v", tok)
		}
		if _, exists := fields[key]; exists {
			return nil, fmt.Errorf("duplicate public metadata key: %s", key)
		}
		var value json.RawMessage
		if err = d.Decode(&value); err != nil {
			return nil, err
		}
		if bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			return nil, fmt.Errorf("null public metadata key: %s", key)
		}
		fields[key] = value
	}
	if _, err = d.Token(); err != nil {
		return nil, err
	}
	if len(fields) != len(keys) {
		return nil, errors.New("public metadata has missing required keys")
	}
	if _, err = d.Token(); err != io.EOF {
		return nil, errors.New("trailing public metadata content")
	}
	return fields, nil
}

// Validate authenticates the exact public root and rejects unsafe addressing.
// It deliberately permits an expired root for offline removal. Installation
// and endpoint verification must separately enforce certificate validity dates.
func (m Manifest) Validate(root []byte) error {
	if m.Version != 1 {
		return errors.New("unsupported public client manifest version")
	}
	ip, err := netip.ParseAddr(m.HostIPv4)
	if err != nil || !ip.Is4() || !ip.IsGlobalUnicast() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.String() != m.HostIPv4 {
		return errors.New("host IPv4 must be canonical usable unicast IPv4")
	}
	address := ip.As4()
	if address[0] == 0 || address[0] >= 224 {
		return errors.New("host IPv4 cannot use an unspecified or reserved address")
	}
	if m.PrefixLength < 1 || m.PrefixLength > 30 {
		return errors.New("host IPv4 prefix must be between 1 and 30")
	}
	prefix := netip.PrefixFrom(ip, m.PrefixLength).Masked()
	v := ip.As4()
	network := prefix.Addr().As4()
	value := uint32(v[0])<<24 | uint32(v[1])<<16 | uint32(v[2])<<8 | uint32(v[3])
	base := uint32(network[0])<<24 | uint32(network[1])<<16 | uint32(network[2])<<8 | uint32(network[3])
	if value == base || value == base|(^uint32(0)>>m.PrefixLength) {
		return errors.New("host IPv4 cannot be the subnet network or broadcast address")
	}
	if err = validateOrigin(m.Origin, ip); err != nil {
		return err
	}
	cert, err := parseRoot(root)
	if err != nil {
		return err
	}
	if !validDigest(m.RootSHA256) {
		return errors.New("root SHA256 must be lowercase 64-digit hexadecimal")
	}
	sum := sha256.Sum256(cert.Raw)
	if hex.EncodeToString(sum[:]) != m.RootSHA256 {
		return errors.New("public root DER SHA256 does not match manifest")
	}
	return nil
}

func validateOrigin(origin string, hostIP netip.Addr) error {
	if len(origin) > 320 || strings.TrimSpace(origin) != origin || strings.ContainsAny(origin, "?#") {
		return errors.New("invalid HTTPS clinic origin")
	}
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Opaque != "" || u.Path != "" || u.RawPath != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawFragment != "" {
		return errors.New("clinic origin must be HTTPS without credentials, path, query or fragment")
	}
	hostname, port, err := net.SplitHostPort(u.Host)
	if err != nil || hostname == "" || port == "" {
		return errors.New("clinic origin must contain a hostname and explicit TCP port")
	}
	number, err := strconv.Atoi(port)
	if err != nil || number < 1 || number > 65535 || strconv.Itoa(number) != port {
		return errors.New("invalid clinic origin TCP port")
	}
	if address, err := netip.ParseAddr(hostname); err == nil {
		if address != hostIP {
			return errors.New("clinic origin IPv4 must match host IPv4")
		}
		return nil
	}
	if len(hostname) > 253 || strings.EqualFold(hostname, "localhost") || strings.HasSuffix(strings.ToLower(hostname), ".localhost") {
		return errors.New("invalid clinic DNS hostname")
	}
	// Browsers can reinterpret numeric/hexadecimal hostname forms as IPv4
	// (for example 127.1 or 0x7f000001), bypassing the exact host-IP check.
	last := hostname[strings.LastIndex(hostname, ".")+1:]
	if _, err := strconv.ParseUint(last, 10, 64); err == nil {
		return errors.New("clinic hostname cannot use an alternate numeric IPv4 form")
	}
	if strings.HasPrefix(strings.ToLower(last), "0x") {
		if _, err := strconv.ParseUint(last[2:], 16, 64); err == nil {
			return errors.New("clinic hostname cannot use a hexadecimal IPv4 form")
		}
	}
	for _, label := range strings.Split(hostname, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return errors.New("invalid clinic DNS hostname label")
		}
		for _, r := range label {
			if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-') {
				return errors.New("clinic DNS hostname must use ASCII DNS labels")
			}
		}
	}
	return nil
}

func parseRoot(root []byte) (*x509.Certificate, error) {
	if len(root) == 0 || len(root) > MaxRootSize {
		return nil, errors.New("public root certificate size outside allowed bounds")
	}
	trimmed := bytes.TrimSpace(root)
	// pem.Decode searches forward after malformed blocks. Count and anchor the
	// complete envelope before decoding so it cannot skip sensitive input and
	// authenticate a later public certificate instead.
	if !bytes.HasPrefix(trimmed, []byte("-----BEGIN CERTIFICATE-----")) ||
		!bytes.HasSuffix(trimmed, []byte("-----END CERTIFICATE-----")) ||
		bytes.Count(trimmed, []byte("-----BEGIN ")) != 1 ||
		bytes.Count(trimmed, []byte("-----END ")) != 1 {
		return nil, errors.New("public root must contain exactly one PEM certificate envelope")
	}
	block, rest := pem.Decode(trimmed)
	if block == nil || block.Type != "CERTIFICATE" || len(block.Headers) != 0 || len(bytes.TrimSpace(rest)) != 0 {
		return nil, errors.New("public root must contain exactly one public PEM certificate")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return nil, fmt.Errorf("invalid public root certificate: %w", err)
	}
	if !cert.IsCA || !cert.BasicConstraintsValid || cert.KeyUsage&x509.KeyUsageCertSign == 0 || len(cert.UnhandledCriticalExtensions) != 0 || !bytes.Equal(cert.RawSubject, cert.RawIssuer) {
		return nil, errors.New("public root must be a self-issued signing CA")
	}
	if err = cert.CheckSignatureFrom(cert); err != nil {
		return nil, fmt.Errorf("public root is not self-signed: %w", err)
	}
	return cert, nil
}

func validDigest(value string) bool {
	if len(value) != 64 || value != strings.ToLower(value) {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}

func Validate(m Manifest, root []byte) error { return m.Validate(root) }

// BuildPackage only accepts public host metadata and both native client tools.
// Its ZIP has a fixed allowlist and reproducible timestamps and ordering.
func BuildPackage(m Manifest, root, x86, x64 []byte) ([]byte, error) {
	if err := m.Validate(root); err != nil {
		return nil, err
	}
	certificate, err := parseRoot(root)
	if err != nil {
		return nil, err
	}
	// Publish only authenticated DER in a canonical public certificate block,
	// never the caller's raw PEM input or decoder-ignored bytes.
	publicRoot := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: certificate.Raw})
	if err := validateExecutable(x86, "386"); err != nil {
		return nil, fmt.Errorf("x86 client: %w", err)
	}
	if err := validateExecutable(x64, "amd64"); err != nil {
		return nil, fmt.Errorf("x64 client: %w", err)
	}
	manifest, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return nil, err
	}
	manifest = append(manifest, '\n')
	instructions := []byte(fmt.Sprintf("حزمة إعداد أجهزة PraxisRX للعيادة\r\n\r\nعنوان العيادة: %s\r\nعنوان الخادم: %s/%d\r\nبصمة SHA256 للشهادة العامة (DER): %s\r\n\r\n1. فك ضغط الحزمة بالكامل في مجلد واحد.\r\n2. قارن عنوان العيادة والبصمة المعروضة بمعلومات التثبيت على جهاز خادم العيادة قبل منح الثقة. الحزمة وحدها لا تثبت هوية الخادم.\r\n3. شغّل ملف PraxisRX-Client-Setup-windows-x64.exe لويندوز 64 بت، أو PraxisRX-Client-Setup-windows-x86.exe لويندوز 32 بت، بصلاحيات المسؤول.\r\n4. اختر التثبيت، أو الإصلاح عند وجود تثبيت سابق. يحتفظ الإعداد بإعدادات الشبكة الحالية تلقائياً. استخدم خيار العنوان الثابت فقط إذا كانت شبكة العيادة تتطلب ذلك، واختر عنواناً فريداً لهذا الجهاز ولا تستخدم عنوان الخادم. البوابة اختيارية، وترك DNS فارغاً يختار DNS التلقائي.\r\n5. للإزالة استخدم تطبيقات Windows أو أداة إعداد العميل المثبتة؛ تعمل الإزالة دون اتصال بالخادم.\r\n\r\nاترك جدار حماية Windows وMicrosoft Defender وSmartScreen مفعّلة. لا تشارك مفاتيح خاصة أو ملفات تشغيل أو استرداد أو بيانات مرضى.\r\n", m.Origin, m.HostIPv4, m.PrefixLength, m.RootSHA256))
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for _, member := range []struct {
		name string
		data []byte
	}{{ManifestName, manifest}, {RootCertificateName, publicRoot}, {ClientX86Name, x86}, {ClientX64Name, x64}, {InstructionsName, instructions}} {
		h := &zip.FileHeader{Name: member.name, Method: zip.Deflate}
		h.SetModTime(time.Date(1980, 1, 1, 0, 0, 0, 0, time.UTC))
		h.SetMode(0644)
		w, err := z.CreateHeader(h)
		if err != nil {
			return nil, err
		}
		if _, err = w.Write(member.data); err != nil {
			return nil, err
		}
	}
	if err = z.Close(); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

func validateExecutable(data []byte, arch string) error {
	if len(data) == 0 || len(data) > MaxExecutableSize {
		return errors.New("client executable size outside allowed bounds")
	}
	f, err := pe.NewFile(bytes.NewReader(data))
	if err != nil {
		return fmt.Errorf("invalid Windows PE client executable: %w", err)
	}
	defer f.Close()
	wanted := uint16(pe.IMAGE_FILE_MACHINE_I386)
	if arch == "amd64" {
		wanted = pe.IMAGE_FILE_MACHINE_AMD64
	}
	if f.Machine != wanted || f.Characteristics&pe.IMAGE_FILE_EXECUTABLE_IMAGE == 0 || f.Characteristics&pe.IMAGE_FILE_DLL != 0 || len(f.Sections) == 0 {
		return errors.New("client PE architecture or executable type mismatch")
	}
	var entry uint32
	switch h := f.OptionalHeader.(type) {
	case *pe.OptionalHeader32:
		if arch != "386" || h.Magic != 0x10b || h.SizeOfImage == 0 || (h.Subsystem != 2 && h.Subsystem != 3) {
			return errors.New("invalid x86 executable header")
		}
		entry = h.AddressOfEntryPoint
	case *pe.OptionalHeader64:
		if arch != "amd64" || h.Magic != 0x20b || h.SizeOfImage == 0 || (h.Subsystem != 2 && h.Subsystem != 3) {
			return errors.New("invalid x64 executable header")
		}
		entry = h.AddressOfEntryPoint
	default:
		return errors.New("missing Windows executable optional header")
	}
	validEntry := false
	for _, section := range f.Sections {
		if uint64(section.Offset)+uint64(section.Size) > uint64(len(data)) {
			return errors.New("client PE section exceeds executable size")
		}
		size := section.VirtualSize
		if size < section.Size {
			size = section.Size
		}
		if entry != 0 && section.Characteristics&0x20000000 != 0 && uint64(entry) >= uint64(section.VirtualAddress) && uint64(entry) < uint64(section.VirtualAddress)+uint64(size) {
			validEntry = true
		}
	}
	if !validEntry {
		return errors.New("client PE entrypoint must be executable")
	}
	return nil
}

// ParseExecutablePayload verifies the independent, build-generated client ZIP.
// Hashes establish build integrity; the host-specific manifest and CA establish
// the public clinic information presented to the operator.
func ParseExecutablePayload(data []byte) ([]byte, []byte, error) {
	if len(data) == 0 || len(data) > 2*MaxExecutableSize+MaxManifestSize+4096 {
		return nil, nil, errors.New("bundled client payload size outside allowed bounds")
	}
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, nil, err
	}
	if len(z.File) != 3 {
		return nil, nil, errors.New("bundled client payload must contain exactly both clients and hash metadata")
	}
	members := map[string][]byte{}
	for _, f := range z.File {
		limit := MaxExecutableSize
		if f.Name == ExecutableManifestName {
			limit = MaxManifestSize
		} else if f.Name != ClientX86Name && f.Name != ClientX64Name {
			return nil, nil, fmt.Errorf("unexpected client payload member: %s", f.Name)
		}
		if _, exists := members[f.Name]; exists {
			return nil, nil, errors.New("duplicate client payload member")
		}
		if !f.Mode().IsRegular() || f.Flags&1 != 0 || (f.Method != zip.Store && f.Method != zip.Deflate) || f.UncompressedSize64 > uint64(limit) {
			return nil, nil, errors.New("invalid client payload member type or size")
		}
		r, err := f.Open()
		if err != nil {
			return nil, nil, err
		}
		body, readErr := io.ReadAll(io.LimitReader(r, int64(limit)+1))
		closeErr := r.Close()
		if readErr != nil {
			return nil, nil, readErr
		}
		if closeErr != nil {
			return nil, nil, closeErr
		}
		if len(body) > limit || uint64(len(body)) != f.UncompressedSize64 {
			return nil, nil, errors.New("client payload decompressed size mismatch")
		}
		members[f.Name] = body
	}
	metadata, err := strictObject(members[ExecutableManifestName], MaxManifestSize, "version", "x86", "x64")
	if err != nil {
		return nil, nil, err
	}
	var version int
	if err = json.Unmarshal(metadata["version"], &version); err != nil || version != 1 {
		return nil, nil, errors.New("unsupported client executable metadata version")
	}
	for _, item := range []struct{ key, name, arch string }{{"x86", ClientX86Name, "386"}, {"x64", ClientX64Name, "amd64"}} {
		fields, err := strictObject(metadata[item.key], MaxManifestSize, "architecture", "sha256")
		if err != nil {
			return nil, nil, err
		}
		var arch, digest string
		if err = json.Unmarshal(fields["architecture"], &arch); err != nil {
			return nil, nil, err
		}
		if err = json.Unmarshal(fields["sha256"], &digest); err != nil {
			return nil, nil, err
		}
		if arch != item.arch || !validDigest(digest) {
			return nil, nil, errors.New("invalid bundled client architecture or SHA256")
		}
		sum := sha256.Sum256(members[item.name])
		if hex.EncodeToString(sum[:]) != digest {
			return nil, nil, errors.New("bundled client executable SHA256 mismatch")
		}
		if err = validateExecutable(members[item.name], item.arch); err != nil {
			return nil, nil, err
		}
	}
	return members[ClientX86Name], members[ClientX64Name], nil
}
