// Package internetaccess holds the clinic's public-address configuration:
// which portals are reachable from the internet, at which host names, and
// how each request on the internet listener is routed.
package internetaccess

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"reflect"
	"strings"

	"github.com/misktech/praxisrx/internal/platform"
)

const (
	ModeSingle       = "single"
	ModeSplit        = "split"
	DefaultLocalPort = 9081
	maxRetiredHosts  = 4
)

var ErrInvalid = errors.New("invalid internet access configuration")

type AccessPolicy struct {
	Issuer   string `json:"issuer"`
	Audience string `json:"audience"`
}

// RetiredHost is an address the clinic used before; browsers that still open
// it are redirected. Portal is "staff", "guardian" or "both".
type RetiredHost struct {
	Host   string `json:"host"`
	Portal string `json:"portal"`
}

type Settings struct {
	Mode            string        `json:"mode"`
	Address         string        `json:"address,omitempty"`
	StaffAddress    string        `json:"staffAddress,omitempty"`
	GuardianAddress string        `json:"guardianAddress,omitempty"`
	StaffEnabled    bool          `json:"staffEnabled"`
	GuardianEnabled bool          `json:"guardianEnabled"`
	LocalPort       int           `json:"localPort"`
	Access          *AccessPolicy `json:"access,omitempty"`
	RetiredHosts    []RetiredHost `json:"retiredHosts,omitempty"`
}

func Default() Settings { return Settings{Mode: ModeSingle, LocalPort: DefaultLocalPort} }

func Parse(raw []byte) (Settings, error) {
	var s Settings
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(&s); err != nil || d.Decode(new(any)) != io.EOF {
		return Settings{}, ErrInvalid
	}
	s.Address = normalHost(s.Address)
	s.StaffAddress = normalHost(s.StaffAddress)
	s.GuardianAddress = normalHost(s.GuardianAddress)
	for i := range s.RetiredHosts {
		s.RetiredHosts[i].Host = normalHost(s.RetiredHosts[i].Host)
	}
	if err := s.Validate(); err != nil {
		return Settings{}, err
	}
	return s, nil
}

func normalHost(h string) string { return strings.ToLower(strings.TrimSpace(h)) }

// ValidHost accepts only a bare public DNS name: no scheme, port, path, IP
// literal, single label or localhost name.
func ValidHost(h string) bool {
	if len(h) < 4 || len(h) > 253 || !strings.Contains(h, ".") || strings.HasSuffix(h, ".") || net.ParseIP(h) != nil || h == "localhost" || strings.HasSuffix(h, ".localhost") {
		return false
	}
	for _, label := range strings.Split(h, ".") {
		if len(label) < 1 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, ch := range label {
			if !(ch >= 'a' && ch <= 'z' || ch >= '0' && ch <= '9' || ch == '-') {
				return false
			}
		}
	}
	return true
}

func (s Settings) Validate() error {
	if s.LocalPort < 1024 || s.LocalPort > 65535 {
		return ErrInvalid
	}
	switch s.Mode {
	case ModeSingle:
		if s.StaffAddress != "" || s.GuardianAddress != "" || s.Address != "" && !ValidHost(s.Address) || s.Enabled() && s.Address == "" {
			return ErrInvalid
		}
	case ModeSplit:
		if s.Address != "" {
			return ErrInvalid
		}
		for _, h := range []string{s.StaffAddress, s.GuardianAddress} {
			if h != "" && !ValidHost(h) {
				return ErrInvalid
			}
		}
		if s.StaffEnabled && s.StaffAddress == "" || s.GuardianEnabled && s.GuardianAddress == "" || s.StaffAddress != "" && s.StaffAddress == s.GuardianAddress {
			return ErrInvalid
		}
	default:
		return ErrInvalid
	}
	if s.Access != nil {
		if (platform.CloudflareAccessConfig{Issuer: s.Access.Issuer, Audience: s.Access.Audience}).Validate() != nil {
			return ErrInvalid
		}
	}
	if len(s.RetiredHosts) > maxRetiredHosts {
		return ErrInvalid
	}
	current := s.configuredHosts()
	seen := map[string]bool{}
	for _, entry := range s.RetiredHosts {
		if !ValidHost(entry.Host) || current[entry.Host] != "" || seen[entry.Host] || entry.Portal != "staff" && entry.Portal != "guardian" && entry.Portal != "both" {
			return ErrInvalid
		}
		seen[entry.Host] = true
	}
	return nil
}

func (s Settings) Enabled() bool { return s.StaffEnabled || s.GuardianEnabled }

func (s Settings) hostFor(portal string) string {
	if s.Mode == ModeSingle {
		return s.Address
	}
	if portal == "staff" {
		return s.StaffAddress
	}
	return s.GuardianAddress
}

// Origin is the public origin serving a portal, or "" while that portal is off.
func (s Settings) Origin(portal string) string {
	if portal == "staff" && !s.StaffEnabled || portal == "guardian" && !s.GuardianEnabled {
		return ""
	}
	if host := s.hostFor(portal); host != "" {
		return "https://" + host
	}
	return ""
}

// configuredEntries lists configured host names in a stable order, whether
// or not their portals are currently on.
func (s Settings) configuredEntries() []RetiredHost {
	if s.Mode == ModeSingle {
		if s.Address == "" {
			return nil
		}
		return []RetiredHost{{Host: s.Address, Portal: "both"}}
	}
	var entries []RetiredHost
	if s.StaffAddress != "" {
		entries = append(entries, RetiredHost{Host: s.StaffAddress, Portal: "staff"})
	}
	if s.GuardianAddress != "" {
		entries = append(entries, RetiredHost{Host: s.GuardianAddress, Portal: "guardian"})
	}
	return entries
}

func (s Settings) configuredHosts() map[string]string {
	hosts := map[string]string{}
	for _, entry := range s.configuredEntries() {
		hosts[entry.Host] = entry.Portal
	}
	return hosts
}

// Hosts lists the host names that currently serve an enabled portal.
func (s Settings) Hosts() []string {
	var hosts []string
	for _, entry := range s.configuredEntries() {
		staff, guardian := s.PortalsAt(entry.Host)
		if staff || guardian {
			hosts = append(hosts, entry.Host)
		}
	}
	return hosts
}

// PortalsAt reports which enabled portals a request host may reach.
func (s Settings) PortalsAt(host string) (staff, guardian bool) {
	host = normalHost(host)
	if host == "" {
		return false, false
	}
	if s.Mode == ModeSingle {
		if host != s.Address {
			return false, false
		}
		return s.StaffEnabled, s.GuardianEnabled
	}
	return host == s.StaffAddress && s.StaffEnabled, host == s.GuardianAddress && s.GuardianEnabled
}

func (s Settings) Retired(host string) (RetiredHost, bool) {
	host = normalHost(host)
	for _, entry := range s.RetiredHosts {
		if entry.Host == host {
			return entry, true
		}
	}
	return RetiredHost{}, false
}

// Retire returns next with the hosts that previous served and next no longer
// uses recorded first, followed by previously retired hosts, without hosts
// next uses again, at most four. The stored list is server-owned: next's own
// RetiredHosts are ignored.
func Retire(previous, next Settings) Settings {
	current := next.configuredHosts()
	var added []RetiredHost
	if previous.Enabled() {
		for _, entry := range previous.configuredEntries() {
			if current[entry.Host] == "" {
				added = append(added, entry)
			}
		}
	}
	next.RetiredHosts = nil
	seen := map[string]bool{}
	for _, entry := range append(added, previous.RetiredHosts...) {
		if seen[entry.Host] || current[entry.Host] != "" || len(next.RetiredHosts) == maxRetiredHosts {
			continue
		}
		seen[entry.Host] = true
		next.RetiredHosts = append(next.RetiredHosts, entry)
	}
	return next
}

// OnlyTurnsOff reports whether next differs from previous solely by switching
// one or both portals off. Such a change may be made from outside the clinic.
func OnlyTurnsOff(previous, next Settings, tokenChanged bool) bool {
	if tokenChanged || next.StaffEnabled && !previous.StaffEnabled || next.GuardianEnabled && !previous.GuardianEnabled {
		return false
	}
	if next.StaffEnabled == previous.StaffEnabled && next.GuardianEnabled == previous.GuardianEnabled {
		return false
	}
	a, b := previous, next
	a.StaffEnabled, a.GuardianEnabled, a.RetiredHosts = false, false, nil
	b.StaffEnabled, b.GuardianEnabled, b.RetiredHosts = false, false, nil
	return reflect.DeepEqual(a, b)
}
