// Package setup coordinates the native installer. Host changes are supplied by
// Effects so controller verification never installs a service or changes trust.
package setup

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
)

type Locations struct{ ProgramFiles, ProgramData string }
type Options struct {
	DataDir          string
	BackupDir        string
	LAN              bool
	Hostname         string
	LANIPs           []string
	RequireBitLocker bool
	Network          *NetworkPlan
}

// Runtime is the persisted clinic-server runtime contract. There are no
// installer credentials or recovery secrets in this configuration.
type Runtime struct {
	Development      bool   `json:"development"`
	DataDir          string `json:"dataDir"`
	BackupDir        string `json:"backupDir"`
	StateDir         string `json:"stateDir"`
	RequireBitLocker bool   `json:"requireBitLocker"`
	Listen           string `json:"listen"`
	LANOrigin        string `json:"lanOrigin"`
	CertificateFile  string `json:"certificateFile"`
	PrivateKeyFile   string `json:"privateKeyFile"`
	AttestationDir   string `json:"attestationDir"`
}

type Plan struct {
	AppDir       string       `json:"appDir"`
	Executable   string       `json:"executable"`
	ConfigDir    string       `json:"configDir"`
	ConfigFile   string       `json:"configFile"`
	JournalFile  string       `json:"journalFile"`
	RecoveryFile string       `json:"recoveryFile"`
	Runtime      Runtime      `json:"runtime"`
	LAN          bool         `json:"lan"`
	SANs         []string     `json:"sans"`
	Steps        []string     `json:"steps"`
	Network      *NetworkPlan `json:"network,omitempty"`
}

func NewPlan(loc Locations, o Options) (Plan, error) {
	var p Plan
	if !filepath.IsAbs(loc.ProgramFiles) || !filepath.IsAbs(loc.ProgramData) {
		return p, errors.New("Windows known folders must be absolute")
	}
	p.AppDir = filepath.Join(loc.ProgramFiles, "PraxisRX")
	p.Executable = filepath.Join(p.AppDir, "clinic-server.exe")
	namespace := filepath.Join(loc.ProgramData, "PraxisRX")
	p.ConfigDir = filepath.Join(namespace, "config")
	p.ConfigFile = filepath.Join(p.ConfigDir, "runtime.json")
	p.JournalFile = filepath.Join(p.ConfigDir, "setup-state.json")
	p.RecoveryFile = filepath.Join(namespace, "recovery", "clinic-recovery.pkg")
	p.Runtime = Runtime{DataDir: o.DataDir, BackupDir: o.BackupDir, StateDir: filepath.Join(namespace, "state"), RequireBitLocker: o.RequireBitLocker, Listen: "127.0.0.1:8443", LANOrigin: "https://PraxisRX:8443", AttestationDir: filepath.Join(p.ConfigDir, "protection")}
	if p.Runtime.DataDir == "" {
		p.Runtime.DataDir = filepath.Join(namespace, "data")
	}
	if p.Runtime.BackupDir == "" {
		p.Runtime.BackupDir = filepath.Join(namespace, "backups")
	}
	p.Runtime.CertificateFile = filepath.Join(p.Runtime.StateDir, "tls", "server.crt")
	p.Runtime.PrivateKeyFile = filepath.Join(p.Runtime.StateDir, "tls", "server.key")
	p.LAN = o.LAN
	if o.Network != nil {
		copy := *o.Network
		copy.DNS = append([]string(nil), o.Network.DNS...)
		p.Network = &copy
	}
	p.SANs = []string{"PraxisRX"}
	if o.LAN {
		p.Runtime.Listen = ":8443"
		p.SANs = append(p.SANs, lanSubjectNames(o.Hostname, o.LANIPs, p.Network)...)
	}
	p.Steps = planSteps(p.LAN, p.Network)
	return p, p.Validate()
}

// lanSubjectNames lists the certificate names a clinic network host adds to
// its primary PraxisRX name: a valid computer name and each usable IPv4
// address, including the selected static host address.
func lanSubjectNames(hostname string, lanIPs []string, network *NetworkPlan) []string {
	names := []string{}
	if len(hostname) <= 253 && regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$`).MatchString(hostname) && !strings.EqualFold(hostname, "PraxisRX") {
		names = append(names, hostname)
	}
	seen := map[string]bool{}
	ips := []string{}
	candidates := append([]string(nil), lanIPs...)
	if network != nil {
		candidates = append(candidates, network.IPv4)
	}
	for _, raw := range candidates {
		ip := net.ParseIP(raw)
		if ip == nil || ip.To4() == nil || !ip.IsGlobalUnicast() || ip.IsLoopback() {
			continue
		}
		name := ip.String()
		if !seen[name] {
			seen[name] = true
			ips = append(ips, name)
		}
	}
	sort.Strings(ips)
	return append(names, ips...)
}

func planSteps(lan bool, network *NetworkPlan) []string {
	steps := []string{"protect installation directories", "verify and copy embedded release", "write runtime configuration", "provision HTTPS", "initialize encrypted recovery and first backup", "install native service", "trust clinic public root on this computer", "configure local PraxisRX name"}
	if lan {
		if network != nil {
			steps = append(steps, "configure and verify selected host IPv4 network")
		}
		steps = append(steps, "allow private LAN traffic through Windows Firewall")
	}
	return append(steps, "start and verify HTTPS health", "create desktop and Start Menu shortcuts")
}

func (p Plan) Validate() error {
	return p.validateWithPathCheck(RejectReparse)
}

// Explicit permission-repair eligibility validates the persisted schema without
// probing service-writable or external storage while those paths are untrusted.
// Normal installation/resume keeps the original RejectReparse checks above.
func (p Plan) validateWithPathCheck(check func(string) error) error {
	if p.Network != nil {
		if !p.LAN {
			return errors.New("local-only setup cannot change network adapter settings")
		}
		if err := p.Network.Validate(); err != nil {
			return err
		}
	}
	for _, path := range []string{p.AppDir, p.ConfigDir, p.Runtime.StateDir, p.Runtime.DataDir, p.Runtime.BackupDir, filepath.Dir(p.RecoveryFile)} {
		if !filepath.IsAbs(path) || filepath.Clean(path) == filepath.VolumeName(path)+string(filepath.Separator) {
			return errors.New("choose an absolute clinic subfolder, not a drive root")
		}
		if err := check(path); err != nil {
			return err
		}
	}
	if p.Executable != filepath.Join(p.AppDir, "clinic-server.exe") || p.ConfigFile != filepath.Join(p.ConfigDir, "runtime.json") || p.JournalFile != filepath.Join(p.ConfigDir, "setup-state.json") {
		return errors.New("installer authority paths are inconsistent")
	}
	if p.Runtime.StateDir != filepath.Join(filepath.Dir(p.ConfigDir), "state") || p.Runtime.AttestationDir != filepath.Join(p.ConfigDir, "protection") || p.RecoveryFile != filepath.Join(filepath.Dir(p.ConfigDir), "recovery", "clinic-recovery.pkg") {
		return errors.New("installer state must remain in the managed ProgramData namespace")
	}
	for _, a := range []string{p.Runtime.DataDir, p.Runtime.BackupDir} {
		for _, b := range []string{p.AppDir, p.ConfigDir, p.Runtime.StateDir, filepath.Dir(p.RecoveryFile)} {
			if overlap(a, b) {
				return errors.New("data and backup folders must be outside installer authority folders")
			}
		}
	}
	if overlap(p.Runtime.DataDir, p.Runtime.BackupDir) {
		return errors.New("data and backup folders must be separate and cannot contain each other")
	}
	if p.Runtime.CertificateFile != filepath.Join(p.Runtime.StateDir, "tls", "server.crt") || p.Runtime.PrivateKeyFile != filepath.Join(p.Runtime.StateDir, "tls", "server.key") {
		return errors.New("TLS authority must remain in protected state")
	}
	// Retained local journals may still use localhost. Both accepted local
	// origins remain constrained to the loopback listener; other names, ports
	// and URL components must never turn local mode into remote access.
	localOrigin := isBrandedLocalOrigin(p.Runtime.LANOrigin) || p.Runtime.LANOrigin == "https://localhost:8443"
	if (!p.LAN && (p.Runtime.Listen != "127.0.0.1:8443" || !localOrigin)) || (p.LAN && p.Runtime.Listen != ":8443") {
		return errors.New("network mode and listener do not match")
	}
	return nil
}

func overlap(a, b string) bool { return inside(a, b) || inside(b, a) }
func inside(a, b string) bool {
	if strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) {
		return true
	}
	rel, err := filepath.Rel(a, b)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// RejectReparse checks every existing ancestor before privileged writes.
func RejectReparse(path string) error {
	for current := filepath.Clean(path); ; current = filepath.Dir(current) {
		info, err := os.Lstat(current)
		if err == nil && info.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("reparse or symbolic-link folder is not allowed: %s", current)
		}
		if err != nil && !os.IsNotExist(err) {
			return err
		}
		parent := filepath.Dir(current)
		if parent == current {
			break
		}
	}
	return nil
}

func ValidatePassphrase(secret, confirmation string) error {
	if !utf8.ValidString(secret) || strings.ContainsAny(secret, "\x00\r\n") || utf8.RuneCountInString(secret) < 16 || len(secret) > 512 {
		return errors.New("استخدم عبارة استرداد من 16 حرفاً على الأقل، بحد أقصى 512 بايت، دون أسطر جديدة")
	}
	if secret != confirmation {
		return errors.New("عبارتا الاسترداد غير متطابقتين")
	}
	return nil
}
