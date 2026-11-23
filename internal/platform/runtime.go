package platform

import (
	"encoding/json"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/localstorage"
	"log/slog"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type Runtime struct {
	Development      bool   `json:"development"`
	DataDir          string `json:"dataDir"`
	BackupDir        string `json:"backupDir"`
	StateDir         string `json:"stateDir,omitempty"`
	RequireBitLocker bool   `json:"requireBitLocker,omitempty"`
	Listen           string `json:"listen"`
	LANOrigin        string `json:"lanOrigin"`
	CertificateFile  string `json:"certificateFile"`
	PrivateKeyFile   string `json:"privateKeyFile"`
	AttestationDir   string `json:"attestationDir,omitempty"`
	// LegacyTunnelFields names manual-tunnel keys found in runtime.json. They
	// are ignored: internet access is managed from the administration space.
	LegacyTunnelFields string `json:"-"`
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
	var present map[string]json.RawMessage
	if json.Unmarshal(b, &present) == nil {
		var legacy []string
		for _, name := range []string{"cloudflareAccess", "cloudflaredService", "guardianOrigin", "remoteGuardianListen", "remoteStaffListen", "staffOrigin"} {
			if _, ok := present[name]; ok {
				legacy = append(legacy, name)
			}
		}
		if len(legacy) > 0 {
			c.LegacyTunnelFields = strings.Join(legacy, ",")
			slog.Warn("legacy tunnel configuration ignored; use Internet Access in administration", "fields", c.LegacyTunnelFields)
		}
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
		return nil
	}
	if c.AttestationDir != "" && (within(c.DataDir, c.AttestationDir) || within(c.BackupDir, c.AttestationDir) || within(c.EffectiveStateDir(), c.AttestationDir)) {
		return errors.New("storage attestation authority must be outside service-writable storage")
	}
	if _, port, e := net.SplitHostPort(c.Listen); e != nil {
		return errors.New("listener requires a valid port")
	} else if n, e := strconv.Atoi(port); e != nil || n < 1 || n > 65535 {
		return errors.New("listener requires a valid port")
	}
	if c.CertificateFile == "" || c.PrivateKeyFile == "" || c.LANOrigin == "" {
		return errors.New("trusted LAN HTTPS configuration is required")
	}
	if u, err := url.Parse(c.LANOrigin); err != nil || u.Scheme != "https" || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.User != nil {
		return fmt.Errorf("origin must be an HTTPS origin")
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
