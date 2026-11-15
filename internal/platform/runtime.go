package platform

import (
	"encoding/json"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/localstorage"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Runtime struct {
	Development          bool                    `json:"development"`
	DataDir              string                  `json:"dataDir"`
	BackupDir            string                  `json:"backupDir"`
	StateDir             string                  `json:"stateDir,omitempty"`
	RequireBitLocker     bool                    `json:"requireBitLocker,omitempty"`
	Listen               string                  `json:"listen"`
	LANOrigin            string                  `json:"lanOrigin"`
	CertificateFile      string                  `json:"certificateFile"`
	PrivateKeyFile       string                  `json:"privateKeyFile"`
	RemoteStaffListen    string                  `json:"remoteStaffListen"`
	RemoteGuardianListen string                  `json:"remoteGuardianListen"`
	StaffOrigin          string                  `json:"staffOrigin"`
	GuardianOrigin       string                  `json:"guardianOrigin"`
	CloudflaredService   string                  `json:"cloudflaredService,omitempty"`
	AttestationDir       string                  `json:"attestationDir,omitempty"`
	CloudflareAccess     *CloudflareAccessConfig `json:"cloudflareAccess,omitempty"`
}

// EffectiveStateDir preserves the layout of configurations created before
// separate protected state directories were introduced.
func (c Runtime) EffectiveStateDir() string {
	if c.StateDir != "" {
		return c.StateDir
	}
	return c.DataDir
}

func LoadRuntime(path string) (Runtime, error) {
	var c Runtime
	b, err := os.ReadFile(path)
	if err != nil {
		return c, err
	}
	if err = json.Unmarshal(b, &c); err != nil {
		return c, err
	}
	// Historical native configurations can explicitly name the data directory
	// as state. Interpret that spelling as the existing omitted-state layout
	// in memory only; direct validation and vault construction remain strict.
	if c.StateDir != "" && c.DataDir != "" && strings.EqualFold(filepath.Clean(c.StateDir), filepath.Clean(c.DataDir)) {
		c.StateDir = ""
	}
	if !c.Development && c.AttestationDir == "" {
		c.AttestationDir = filepath.Join(filepath.Dir(path), "protection")
	}
	return c, c.Validate()
}
func (c *Runtime) Validate() error {
	if c.CloudflareAccess != nil {
		if err := c.CloudflareAccess.Validate(); err != nil {
			return err
		}
		if c.Development || c.RemoteStaffListen == "" || c.StaffOrigin == "" {
			return errors.New("Cloudflare Access requires a production staff tunnel listener and origin")
		}
	}
	if c.DataDir == "" || c.BackupDir == "" {
		return errors.New("dataDir and backupDir are required")
	}
	if err := localstorage.Validate(c.DataDir); err != nil {
		return err
	}
	if c.StateDir != "" {
		if err := localstorage.Validate(c.StateDir); err != nil {
			return err
		}
	}
	var err error
	c.DataDir, err = filepath.Abs(c.DataDir)
	if err != nil {
		return err
	}
	c.BackupDir, err = filepath.Abs(c.BackupDir)
	if err != nil {
		return err
	}
	for _, path := range []string{c.DataDir, c.BackupDir} {
		if path == filepath.VolumeName(path)+string(filepath.Separator) {
			return errors.New("storage repository must not be a filesystem root")
		}
	}
	if filepath.Clean(c.DataDir) == filepath.Clean(c.BackupDir) {
		return errors.New("backup repository must be separate from primary data")
	}
	if within(c.DataDir, c.BackupDir) || within(c.BackupDir, c.DataDir) {
		return errors.New("storage repositories cannot contain each other")
	}
	if c.StateDir != "" {
		c.StateDir, err = filepath.Abs(c.StateDir)
		if err != nil {
			return err
		}
		if err = validateSeparateStateDirectory(c.DataDir, c.BackupDir, c.StateDir); err != nil {
			return err
		}
	}
	if err = rejectSymlink(c.DataDir); err != nil {
		return err
	}
	if err = rejectSymlink(c.BackupDir); err != nil {
		return err
	}
	if c.Listen == "" {
		if c.Development {
			c.Listen = "127.0.0.1:8080"
		} else {
			c.Listen = ":8443"
		}
	}
	if c.Development {
		host, _, err := net.SplitHostPort(c.Listen)
		if err != nil || host != "127.0.0.1" {
			return errors.New("development listener must be 127.0.0.1")
		}
		if c.RemoteStaffListen != "" || c.RemoteGuardianListen != "" {
			return errors.New("development mode cannot expose remote listeners")
		}
		return nil
	}
	if c.CloudflaredService == "" {
		c.CloudflaredService = "cloudflared"
	}
	if c.AttestationDir != "" && (within(c.DataDir, c.AttestationDir) || within(c.BackupDir, c.AttestationDir) || within(c.EffectiveStateDir(), c.AttestationDir)) {
		return errors.New("storage attestation authority must be outside service-writable storage")
	}
	ports := map[string]bool{}
	for _, listen := range []string{c.Listen, c.RemoteStaffListen, c.RemoteGuardianListen} {
		if listen == "" {
			continue
		}
		_, port, e := net.SplitHostPort(listen)
		n, e2 := strconv.Atoi(port)
		if e != nil || e2 != nil || n < 1 || n > 65535 || ports[port] {
			return errors.New("listeners require distinct valid ports")
		}
		ports[port] = true
	}
	if c.CertificateFile == "" || c.PrivateKeyFile == "" || c.LANOrigin == "" {
		return errors.New("trusted LAN HTTPS configuration is required")
	}
	for _, origin := range []string{c.LANOrigin, c.StaffOrigin, c.GuardianOrigin} {
		if origin == "" {
			continue
		}
		u, err := url.Parse(origin)
		if err != nil || u.Scheme != "https" || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
			return fmt.Errorf("origin must be an HTTPS origin")
		}
	}
	if c.RemoteStaffListen != "" && c.StaffOrigin == "" || c.RemoteGuardianListen != "" && c.GuardianOrigin == "" {
		return errors.New("configured tunnel listeners require corresponding public HTTPS origins")
	}
	if c.StaffOrigin != "" && c.GuardianOrigin != "" && strings.EqualFold(c.StaffOrigin, c.GuardianOrigin) {
		return errors.New("staff and guardian public origins must be distinct")
	}
	for _, path := range []*string{&c.CertificateFile, &c.PrivateKeyFile} {
		abs, e := filepath.Abs(*path)
		if e != nil || !within(filepath.Join(c.EffectiveStateDir(), "tls"), abs) {
			return errors.New("TLS material must remain inside protected state directory/tls")
		}
		if e = rejectSymlink(abs); e != nil {
			return e
		}
		*path = abs
	}
	for _, listen := range []string{c.RemoteStaffListen, c.RemoteGuardianListen} {
		if listen == "" {
			continue
		}
		host, _, err := net.SplitHostPort(listen)
		if err != nil || host != "127.0.0.1" {
			return errors.New("tunnel listeners must bind only to 127.0.0.1")
		}
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	binaryDir := filepath.Dir(exe)
	rel, err := filepath.Rel(binaryDir, c.DataDir)
	if err != nil || rel == "." || (!strings.HasPrefix(rel, ".."+string(filepath.Separator)) && rel != "..") {
		return errors.New("dataDir must be outside executable directory")
	}
	return nil
}

func validateSeparateStateDirectory(dataDir, backupDir, stateDir string) error {
	if stateDir == filepath.VolumeName(stateDir)+string(filepath.Separator) {
		return errors.New("stateDir must not be a filesystem root")
	}
	for _, dir := range []string{dataDir, backupDir} {
		if dir != "" && (within(dir, stateDir) || within(stateDir, dir)) {
			return errors.New("stateDir must be separate from data and backup repositories without containing overlap")
		}
	}
	if err := rejectSymlink(stateDir); err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if within(filepath.Dir(exe), stateDir) {
		return errors.New("stateDir must be outside executable directory")
	}
	return nil
}
