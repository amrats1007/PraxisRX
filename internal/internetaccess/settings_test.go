package internetaccess

import (
	"strings"
	"testing"
)

func TestParseAcceptsBothModes(t *testing.T) {
	single, err := Parse([]byte(`{"mode":"single","address":"Clinic.Example.com","staffEnabled":true,"guardianEnabled":true,"localPort":9081}`))
	if err != nil {
		t.Fatal(err)
	}
	if single.Address != "clinic.example.com" || single.Origin("staff") != "https://clinic.example.com" || single.Origin("guardian") != "https://clinic.example.com" {
		t.Fatalf("single mode origins: %+v", single)
	}
	split, err := Parse([]byte(`{"mode":"split","staffAddress":"staff.example.com","guardianAddress":"parents.example.com","staffEnabled":true,"guardianEnabled":false,"localPort":9081}`))
	if err != nil {
		t.Fatal(err)
	}
	if split.Origin("staff") != "https://staff.example.com" || split.Origin("guardian") != "" {
		t.Fatalf("split mode origins: %+v", split)
	}
	if got := strings.Join(split.Hosts(), ","); got != "staff.example.com" {
		t.Fatalf("hosts = %q", got)
	}
}

func TestParseRejectsUnsafeConfigurations(t *testing.T) {
	for name, raw := range map[string]string{
		"unknown field":        `{"mode":"single","address":"clinic.example.com","localPort":9081,"extra":1}`,
		"scheme in address":    `{"mode":"single","address":"https://clinic.example.com","staffEnabled":true,"localPort":9081}`,
		"port in address":      `{"mode":"single","address":"clinic.example.com:443","staffEnabled":true,"localPort":9081}`,
		"ip address":           `{"mode":"single","address":"203.0.113.7","staffEnabled":true,"localPort":9081}`,
		"localhost":            `{"mode":"single","address":"clinic.localhost","staffEnabled":true,"localPort":9081}`,
		"single label":         `{"mode":"single","address":"clinic","staffEnabled":true,"localPort":9081}`,
		"enabled without host": `{"mode":"single","staffEnabled":true,"localPort":9081}`,
		"split same host":      `{"mode":"split","staffAddress":"a.example.com","guardianAddress":"a.example.com","staffEnabled":true,"guardianEnabled":true,"localPort":9081}`,
		"split stray address":  `{"mode":"split","address":"x.example.com","staffAddress":"a.example.com","staffEnabled":true,"localPort":9081}`,
		"privileged port":      `{"mode":"single","address":"clinic.example.com","localPort":80}`,
		"unknown mode":         `{"mode":"both","address":"clinic.example.com","localPort":9081}`,
		"bad access issuer":    `{"mode":"single","address":"clinic.example.com","localPort":9081,"access":{"issuer":"https://evil.example.com","audience":"aud"}}`,
		"trailing data":        `{"mode":"single","localPort":9081}{}`,
	} {
		if _, err := Parse([]byte(raw)); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
}

func TestPortalsAtFollowsModeAndToggles(t *testing.T) {
	single := Settings{Mode: ModeSingle, Address: "clinic.example.com", StaffEnabled: true, LocalPort: 9081}
	if staff, guardian := single.PortalsAt("CLINIC.example.com"); !staff || guardian {
		t.Fatalf("single host portals = %v %v", staff, guardian)
	}
	split := Settings{Mode: ModeSplit, StaffAddress: "staff.example.com", GuardianAddress: "parents.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}
	if staff, guardian := split.PortalsAt("parents.example.com"); staff || !guardian {
		t.Fatalf("guardian host portals = %v %v", staff, guardian)
	}
	if staff, guardian := split.PortalsAt("other.example.com"); staff || guardian {
		t.Fatal("unknown host served a portal")
	}
}

func TestRetireKeepsOldHostsForRedirects(t *testing.T) {
	previous := Settings{Mode: ModeSingle, Address: "clinic.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}
	next := Settings{Mode: ModeSplit, StaffAddress: "staff.example.com", GuardianAddress: "parents.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}
	got := Retire(previous, next)
	if len(got.RetiredHosts) != 1 || got.RetiredHosts[0] != (RetiredHost{Host: "clinic.example.com", Portal: "both"}) {
		t.Fatalf("retired = %+v", got.RetiredHosts)
	}
	back := Retire(got, previous)
	if len(back.RetiredHosts) != 2 {
		t.Fatalf("retired after switching back = %+v", back.RetiredHosts)
	}
	for _, entry := range back.RetiredHosts {
		if entry.Host == "clinic.example.com" {
			t.Fatal("a host in use again must not stay retired")
		}
	}
	if err := back.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestOnlyTurnsOffAllowsSwitchingPortalsOffOnly(t *testing.T) {
	on := Settings{Mode: ModeSingle, Address: "clinic.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}
	off := on
	off.StaffEnabled, off.GuardianEnabled = false, false
	if !OnlyTurnsOff(on, off, false) {
		t.Fatal("switching off was refused")
	}
	moved := off
	moved.Address = "other.example.com"
	if OnlyTurnsOff(on, moved, false) || OnlyTurnsOff(on, off, true) || OnlyTurnsOff(off, on, false) || OnlyTurnsOff(on, on, false) {
		t.Fatal("a change other than switching off was allowed")
	}
}
