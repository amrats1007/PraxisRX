//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

type NativeEffects struct {
	ClientPackageBuilder func(context.Context, Plan, []byte) ([]byte, error)
}

func (NativeEffects) SetupNetworkController() NetworkController { return NativeNetworkController{} }

func verifyJournalAuthority(path string) error { return platform.VerifySetupJournalAuthority(path) }
func (NativeEffects) CheckJournalOwnership(_ context.Context, p Plan) error {
	return verifyJournalAuthority(p.JournalFile)
}
func (NativeEffects) CheckPublicationPath(_ context.Context, p Plan, path string) error {
	return platform.VerifySetupPublicationAuthority(path)
}

// InstallNative holds a Windows mutex for the complete transaction. The worker
// stays on its thread because Windows mutex ownership belongs to a thread.
func InstallNative(ctx context.Context, p Plan, payload []byte, secret string, progress func(string)) (Result, error) {
	return InstallNativeWithClientPackage(ctx, p, payload, secret, progress, nil)
}

func InstallNativeWithClientPackage(ctx context.Context, p Plan, payload []byte, secret string, progress func(string), build func(context.Context, Plan, []byte) ([]byte, error)) (Result, error) {
	return installNative(ctx, p, payload, secret, nil, progress, build)
}

func RestoreNativeWithClientPackage(ctx context.Context, p Plan, payload []byte, input RestoreRequest, progress func(string), build func(context.Context, Plan, []byte) ([]byte, error)) (Result, error) {
	return installNative(ctx, p, payload, input.Passphrase, &input, progress, build)
}

func installNative(ctx context.Context, p Plan, payload []byte, secret string, input *RestoreRequest, progress func(string), build func(context.Context, Plan, []byte) ([]byte, error)) (Result, error) {
	return withSetupMutex(ctx, p, func() (Result, error) {
		return install(ctx, p, payload, secret, input, NativeEffects{ClientPackageBuilder: build}, progress)
	})
}

// withSetupMutex holds the machine-wide setup mutex for one complete
// transaction and refuses to start while an update is pending.
func withSetupMutex(ctx context.Context, p Plan, run func() (Result, error)) (Result, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	name, _ := windows.UTF16PtrFromString(`Global\PraxisRXSetup`)
	mutex, err := windows.CreateMutex(nil, false, name)
	if err != nil && !errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return Result{}, err
	}
	defer windows.CloseHandle(mutex)
	state, err := windows.WaitForSingleObject(mutex, 0)
	if err != nil {
		return Result{}, err
	}
	if state != windows.WAIT_OBJECT_0 && state != windows.WAIT_ABANDONED {
		return Result{}, errors.New("another PraxisRX setup is already running")
	}
	defer windows.ReleaseMutex(mutex)
	if err := RequireNoPendingUpdate(ctx, p); err != nil {
		return Result{}, err
	}
	return run()
}

func NativeLocations() (Locations, error) {
	files, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return Locations{}, err
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return Locations{}, err
	}
	return Locations{ProgramFiles: files, ProgramData: data}, nil
}

func (NativeEffects) Prepare(_ context.Context, p Plan) error {
	return platform.PrepareSetupDirectories(p.AppDir, p.ConfigDir, p.Runtime.StateDir)
}

func serviceInfo(commandLine string, running bool) (ServiceInfo, error) {
	args, err := windows.DecomposeCommandLine(commandLine)
	if err != nil {
		return ServiceInfo{}, err
	}
	if len(args) != 3 || args[1] != "--config" {
		return ServiceInfo{}, errors.New("existing PraxisRX service has unrelated arguments")
	}
	return ServiceInfo{Exists: true, Executable: args[0], Config: args[2], Running: running}, nil
}

func (NativeEffects) InspectService(_ context.Context) (ServiceInfo, error) {
	m, err := mgr.Connect()
	if err != nil {
		return ServiceInfo{}, err
	}
	defer m.Disconnect()
	s, err := m.OpenService("PraxisRX")
	if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return ServiceInfo{}, nil
	}
	if err != nil {
		return ServiceInfo{}, err
	}
	defer s.Close()
	config, err := s.Config()
	if err != nil {
		return ServiceInfo{}, err
	}
	status, err := s.Query()
	if err != nil {
		return ServiceInfo{}, err
	}
	return serviceInfo(config.BinaryPathName, status.State == svc.Running)
}

func serverCommand(ctx context.Context, p Plan, args []string, secret string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, p.Executable, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if secret != "" {
		cmd.Stdin = strings.NewReader(secret)
	}
	return cmd
}

type boundedOutput struct{ bytes.Buffer }

func (b *boundedOutput) Write(p []byte) (int, error) {
	n := len(p)
	remaining := 64<<10 - b.Len()
	if remaining > 0 {
		if len(p) > remaining {
			p = p[:remaining]
		}
		b.Buffer.Write(p)
	}
	return n, nil
}

func (NativeEffects) RunServer(ctx context.Context, p Plan, args []string, secret string) error {
	if len(args) == 0 {
		return errors.New("missing installer operation")
	}
	cmd := serverCommand(ctx, p, args, secret)
	var output boundedOutput
	cmd.Stdout = &output
	cmd.Stderr = &output
	if err := cmd.Run(); err != nil {
		message := strings.TrimSpace(output.String())
		if secret != "" {
			message = strings.ReplaceAll(message, secret, "[private]")
		}
		if message == "" {
			message = "تعذر تشغيل ملف خدمة العيادة"
		}
		return fmt.Errorf("%s: %s", args[0], message)
	}
	return nil
}

func healthTLS(root []byte, hostname string) (*tls.Config, error) {
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(root) {
		return nil, errors.New("clinic public root certificate is invalid")
	}
	return &tls.Config{RootCAs: pool, ServerName: hostname, MinVersion: tls.VersionTLS13}, nil
}

func (fx NativeEffects) WaitReady(ctx context.Context, p Plan) error {
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	root, err := os.ReadFile(filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt"))
	if err != nil {
		return err
	}
	origin, err := url.Parse(p.Runtime.LANOrigin)
	if err != nil {
		return err
	}
	config, err := healthTLS(root, origin.Hostname())
	if err != nil {
		return err
	}
	transport := &http.Transport{TLSClientConfig: config, DialContext: func(c context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 3 * time.Second}).DialContext(c, network, "127.0.0.1:8443")
	}}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("unexpected health redirect") }}
	tick := time.NewTicker(300 * time.Millisecond)
	defer tick.Stop()
	for {
		info, e := fx.InspectService(ctx)
		if e != nil {
			return e
		}
		if info.Exists && info.Running {
			req, e := http.NewRequestWithContext(ctx, http.MethodGet, p.Runtime.LANOrigin+"/api/v1/health", nil)
			if e != nil {
				return e
			}
			response, e := client.Do(req)
			if e == nil {
				io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
				response.Body.Close()
				if response.StatusCode == http.StatusOK {
					return nil
				}
			}
		}
		select {
		case <-ctx.Done():
			return errors.New("clinic service did not reach certificate-verified HTTPS readiness; encrypted data and recovery are retained")
		case <-tick.C:
		}
	}
}

func rootStore(p Plan) (windows.Handle, *windows.CertContext, error) {
	b, err := os.ReadFile(filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt"))
	if err != nil {
		return 0, nil, err
	}
	block, rest := pem.Decode(b)
	if block == nil || block.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 {
		return 0, nil, errors.New("clinic public root PEM is invalid")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil || !cert.IsCA || time.Now().After(cert.NotAfter) {
		return 0, nil, errors.New("clinic public root is not a valid unexpired CA")
	}
	context, err := windows.CertCreateCertificateContext(windows.X509_ASN_ENCODING|windows.PKCS_7_ASN_ENCODING, &block.Bytes[0], uint32(len(block.Bytes)))
	if err != nil {
		return 0, nil, err
	}
	name, _ := windows.UTF16PtrFromString("ROOT")
	store, err := windows.CertOpenStore(windows.CERT_STORE_PROV_SYSTEM, 0, 0, windows.CERT_SYSTEM_STORE_LOCAL_MACHINE|windows.CERT_STORE_OPEN_EXISTING_FLAG, uintptr(unsafe.Pointer(name)))
	if err != nil {
		windows.CertFreeCertificateContext(context)
		return 0, nil, err
	}
	return store, context, nil
}

func sameCertificate(a, b *windows.CertContext) bool {
	return a.Length == b.Length && bytes.Equal(unsafe.Slice(a.EncodedCert, a.Length), unsafe.Slice(b.EncodedCert, b.Length))
}

func (NativeEffects) TrustRoot(_ context.Context, p Plan) (bool, error) {
	store, cert, err := rootStore(p)
	if err != nil {
		return false, err
	}
	defer windows.CertCloseStore(store, 0)
	defer windows.CertFreeCertificateContext(cert)
	var previous *windows.CertContext
	for {
		next, e := windows.CertEnumCertificatesInStore(store, previous)
		if e != nil {
			break
		}
		previous = next
		if sameCertificate(next, cert) {
			windows.CertFreeCertificateContext(next)
			return false, nil
		}
	}
	if err = windows.CertAddCertificateContextToStore(store, cert, windows.CERT_STORE_ADD_NEW, nil); err != nil {
		return false, err
	}
	return true, nil
}

func (NativeEffects) RemoveRoot(_ context.Context, p Plan) error {
	store, cert, err := rootStore(p)
	if err != nil {
		return err
	}
	defer windows.CertCloseStore(store, 0)
	defer windows.CertFreeCertificateContext(cert)
	var previous *windows.CertContext
	for {
		next, e := windows.CertEnumCertificatesInStore(store, previous)
		if e != nil {
			return nil
		}
		previous = next
		if sameCertificate(next, cert) {
			return windows.CertDeleteCertificateFromStore(next)
		}
	}
}

const firewallRuleName = "PraxisRX Clinic LAN"

func firewallAddArgs(p Plan) []string {
	remote := "LocalSubnet"
	args := []string{"advfirewall", "firewall", "add", "rule", "name=" + firewallRuleName, "dir=in", "action=allow", "enable=yes", "protocol=TCP", "localport=8443"}
	if p.Network != nil {
		remote = hostFirewallSubnet(*p.Network)
		args = append(args, "localip="+p.Network.IPv4)
	}
	return append(args, "remoteip="+remote, "profile=private,domain", "program="+p.Executable)
}

func hostFirewallSubnet(p NetworkPlan) string {
	ip := net.ParseIP(p.IPv4).To4()
	if ip == nil {
		return "invalid"
	}
	mask := net.CIDRMask(p.PrefixLength, 32)
	return ip.Mask(mask).String() + "/" + fmt.Sprint(p.PrefixLength)
}

func firewallAddressEqual(got, want string) bool {
	if strings.EqualFold(got, want) {
		return true
	}
	ip, network, err := net.ParseCIDR(want)
	if err != nil {
		return false
	}
	parts := strings.Split(got, "/")
	if len(parts) != 2 {
		return false
	}
	other := net.ParseIP(parts[0])
	maskIP := net.ParseIP(parts[1])
	if other == nil || maskIP == nil || other.To4() == nil || maskIP.To4() == nil {
		return false
	}
	mask := net.IPMask(maskIP.To4())
	ones, bits := mask.Size()
	wanted, _ := network.Mask.Size()
	return bits == 32 && ones == wanted && other.Mask(mask).Equal(ip.Mask(network.Mask))
}
func netsh(ctx context.Context, args []string) error {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, filepath.Join(system, "netsh.exe"), args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	var output boundedOutput
	cmd.Stdout = &output
	cmd.Stderr = &output
	if err = cmd.Run(); err != nil {
		return fmt.Errorf("Windows Firewall: %s", strings.TrimSpace(output.String()))
	}
	return nil
}
func (NativeEffects) AddFirewall(ctx context.Context, p Plan) (bool, error) {
	rules, err := queryFirewallRules(ctx)
	if err != nil {
		return false, err
	}
	if len(rules) > 0 {
		return false, validateFirewallRules(rules, p)
	}
	if err := netsh(ctx, firewallAddArgs(p)); err != nil {
		return false, err
	}
	rules, err = queryFirewallRules(ctx)
	if err != nil {
		return true, err
	}
	return true, validateFirewallRules(rules, p)
}

type firewallDescriptor struct {
	Name          string   `json:"name"`
	Enabled       string   `json:"enabled"`
	Action        string   `json:"action"`
	Direction     string   `json:"direction"`
	Profile       string   `json:"profile"`
	Program       string   `json:"program"`
	Protocol      string   `json:"protocol"`
	LocalPort     []string `json:"localPort"`
	LocalAddress  []string `json:"localAddress,omitempty"`
	RemoteAddress []string `json:"remoteAddress"`
}

func parseFirewallRules(b []byte) ([]firewallDescriptor, error) {
	var rules []firewallDescriptor
	if len(b) > 64<<10 || json.Unmarshal(bytes.TrimPrefix(b, []byte{0xef, 0xbb, 0xbf}), &rules) != nil {
		return nil, errors.New("Windows Firewall returned invalid rule evidence")
	}
	return rules, nil
}

func validateFirewallRules(rules []firewallDescriptor, p Plan) error {
	if len(rules) != 1 {
		return errors.New("the clinic firewall rule is missing or has conflicting duplicates")
	}
	rule := rules[0]
	addressOK := len(rule.RemoteAddress) == 1 && strings.EqualFold(rule.RemoteAddress[0], "LocalSubnet") && (len(rule.LocalAddress) == 0 || (len(rule.LocalAddress) == 1 && strings.EqualFold(rule.LocalAddress[0], "Any")))
	if p.Network != nil {
		addressOK = len(rule.LocalAddress) == 1 && rule.LocalAddress[0] == p.Network.IPv4 && len(rule.RemoteAddress) == 1 && firewallAddressEqual(rule.RemoteAddress[0], hostFirewallSubnet(*p.Network))
	}
	profiles := strings.Split(strings.ReplaceAll(rule.Profile, " ", ""), ",")
	sort.Strings(profiles)
	if rule.Name != firewallRuleName || !strings.EqualFold(rule.Enabled, "True") || rule.Action != "Allow" || rule.Direction != "Inbound" || strings.Join(profiles, ",") != "Domain,Private" || !strings.EqualFold(filepath.Clean(rule.Program), filepath.Clean(p.Executable)) || (rule.Protocol != "TCP" && rule.Protocol != "6") || len(rule.LocalPort) != 1 || rule.LocalPort[0] != "8443" || !addressOK {
		return errors.New("an existing clinic firewall rule has unrelated or unsafe settings; it was retained without alteration")
	}
	return nil
}

func queryFirewallRules(ctx context.Context) ([]firewallDescriptor, error) {
	// The command is constant: no user-controlled path or value is interpolated
	// into PowerShell. Compare the returned application path in Go instead.
	const script = `$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$found=@(Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction Stop | Where-Object {$_.DisplayName -eq 'PraxisRX Clinic LAN'});$result=@(foreach($r in $found){$p=$r|Get-NetFirewallPortFilter -ErrorAction Stop;$a=$r|Get-NetFirewallApplicationFilter -ErrorAction Stop;$d=$r|Get-NetFirewallAddressFilter -ErrorAction Stop;@{name=[string]$r.DisplayName;enabled=[string]$r.Enabled;action=[string]$r.Action;direction=[string]$r.Direction;profile=[string]$r.Profile;program=[string]$a.Program;protocol=[string]$p.Protocol;localPort=@($p.LocalPort);localAddress=@($d.LocalAddress);remoteAddress=@($d.RemoteAddress)}});ConvertTo-Json -InputObject $result -Depth 4 -Compress`
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	var output, failures boundedOutput
	cmd.Stdout = &output
	cmd.Stderr = &failures
	if err = cmd.Run(); err != nil {
		return nil, errors.New("Windows Firewall rule evidence could not be queried; existing rules were retained")
	}
	return parseFirewallRules(output.Bytes())
}
func (NativeEffects) RemoveFirewall(ctx context.Context, p Plan) error {
	return netsh(ctx, []string{"advfirewall", "firewall", "delete", "rule", "name=" + firewallRuleName, "program=" + p.Executable})
}

func (NativeEffects) Shortcuts(_ context.Context, p Plan) ([]string, error) {
	desktop, err := windows.KnownFolderPath(windows.FOLDERID_PublicDesktop, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return nil, err
	}
	programs, err := windows.KnownFolderPath(windows.FOLDERID_CommonPrograms, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return nil, err
	}
	content := []byte("[InternetShortcut]\r\nURL=" + p.Runtime.LANOrigin + "/\r\n")
	created := []string{}
	for _, dir := range []string{desktop, programs} {
		if err = RejectReparse(dir); err != nil {
			return created, err
		}
		path := filepath.Join(dir, "PraxisRX.url")
		_, statErr := os.Stat(path)
		if err = publishOwned(path, content); err != nil {
			return created, err
		}
		if os.IsNotExist(statErr) {
			created = append(created, path)
		}
	}
	return created, nil
}

func (NativeEffects) RemoveShortcut(_ context.Context, path string) error {
	if err := RejectReparse(path); err != nil {
		return err
	}
	if filepath.Base(path) != "PraxisRX.url" {
		return errors.New("refusing unrelated shortcut cleanup")
	}
	return os.Remove(path)
}

func OpenFrontend(origin string) error {
	verb, _ := windows.UTF16PtrFromString("open")
	target, err := windows.UTF16PtrFromString(origin)
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, verb, target, nil, nil, windows.SW_SHOWNORMAL)
}
