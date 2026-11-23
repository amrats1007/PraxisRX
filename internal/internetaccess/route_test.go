package internetaccess

import (
	"strings"
	"testing"
)

func TestDecideRoutesBothModes(t *testing.T) {
	single := Settings{Mode: ModeSingle, Address: "clinic.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}
	staffOff := single
	staffOff.StaffEnabled = false
	split := Settings{Mode: ModeSplit, StaffAddress: "staff.example.com", GuardianAddress: "parents.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}
	splitStaffOff := split
	splitStaffOff.StaffEnabled = false
	retired := split
	retired.RetiredHosts = []RetiredHost{{Host: "clinic.example.com", Portal: "both"}}
	for _, tc := range []struct {
		name                 string
		s                    Settings
		host, method, uri    string
		code, redirect       string
		status               int
		wantStaff, wantGuard bool
	}{
		{name: "all off", s: Default(), host: "clinic.example.com", method: "GET", uri: "/", code: "remote_access_disabled", status: 403},
		{name: "single page", s: single, host: "clinic.example.com", method: "GET", uri: "/guardian", wantStaff: true, wantGuard: true},
		{name: "host with port", s: single, host: "clinic.example.com:443", method: "GET", uri: "/api/v1/health", wantStaff: true, wantGuard: true},
		{name: "single staff off", s: staffOff, host: "clinic.example.com", method: "POST", uri: "/api/v1/staff/auth/login", code: "remote_access_disabled", status: 403},
		{name: "split wrong portal api", s: split, host: "parents.example.com", method: "GET", uri: "/api/v1/staff/auth/me", code: "not_found", status: 404},
		{name: "split cross portal page", s: split, host: "parents.example.com", method: "GET", uri: "/staff/home?x=1", redirect: "https://staff.example.com/staff/home?x=1"},
		{name: "split cross portal page while off", s: splitStaffOff, host: "parents.example.com", method: "GET", uri: "/staff", wantGuard: true},
		{name: "unknown host", s: single, host: "evil.example.com", method: "GET", uri: "/", code: "forbidden", status: 403},
		{name: "retired page", s: retired, host: "clinic.example.com", method: "GET", uri: "/guardian?tab=1", redirect: "https://parents.example.com/guardian?tab=1"},
		{name: "retired staff page", s: retired, host: "clinic.example.com", method: "GET", uri: "/staff", redirect: "https://staff.example.com/staff"},
		{name: "retired api", s: retired, host: "clinic.example.com", method: "POST", uri: "/api/v1/guardian/auth/login", code: "use_clinic_address", status: 421},
		{name: "unlisted api", s: single, host: "clinic.example.com", method: "GET", uri: "/api/v1/reports", code: "not_found", status: 404},
		{name: "setup read", s: single, host: "clinic.example.com", method: "GET", uri: "/api/v1/setup", wantStaff: true, wantGuard: true},
		{name: "setup write", s: single, host: "clinic.example.com", method: "POST", uri: "/api/v1/setup", code: "not_found", status: 404},
	} {
		path, _, _ := strings.Cut(tc.uri, "?")
		got := Decide(tc.s, tc.host, tc.method, path, tc.uri)
		if got.Code != tc.code || got.Status != tc.status || got.Redirect != tc.redirect || got.Staff != tc.wantStaff || got.Guardian != tc.wantGuard {
			t.Errorf("%s: got %+v", tc.name, got)
		}
	}
}
