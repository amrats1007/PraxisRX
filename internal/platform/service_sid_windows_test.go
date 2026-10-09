//go:build windows

package platform

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// These owner/DACLs were captured after both clinic services had been removed.
// The primary group is immaterial to these validators and is omitted.
const retainedClinicDirectorySDDL = "O:BAD:PAI(A;OICI;RC;;;OW)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;S-1-5-80-4120785311-737203305-2518940607-3483738945-3838872138)"
const retainedClinicJournalSDDL = "O:BAD:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;RC;;;OW)(A;ID;0x1200a9;;;S-1-5-80-4120785311-737203305-2518940607-3483738945-3838872138)"

func TestClinicServiceSIDAuthenticatesRetainedHostDescriptors(t *testing.T) {
	sid, err := clinicServiceSID()
	if err != nil {
		t.Errorf("retained installation identity depends on a live registration: %v", err)
	}
	for _, tc := range []struct {
		name string
		sddl string
	}{
		{"application and config directories", retainedClinicDirectorySDDL},
		{"inherited setup journal", retainedClinicJournalSDDL},
		{"protected runtime config", "O:BAD:PAI(A;;RC;;;OW)(A;;FA;;;SY)(A;;FA;;;BA)(A;;FR;;;S-1-5-80-4120785311-737203305-2518940607-3483738945-3838872138)"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sd := repairFixtureDescriptor(t, tc.sddl)
			before := sd.String()
			if err := validateJournalFileDescriptor(sd, sid); err != nil {
				t.Errorf("retained immutable authority was rejected: %v", err)
			}
			if tc.sddl == retainedClinicDirectorySDDL {
				if err := validatePrivateDescriptor(sd); err != nil {
					t.Errorf("retained private directory was rejected: %v", err)
				}
			}
			if sd.String() != before {
				t.Fatal("read-only authority validation changed the captured descriptor")
			}
		})
	}
}

func TestClinicServiceSIDKeepsRetainedServiceGrantOutOfPermissionRepair(t *testing.T) {
	sid, _ := clinicServiceSID()
	node := &setupPermissionRepairNode{
		original: repairFixtureDescriptor(t, retainedClinicDirectorySDDL),
		policy:   permissionRepairPolicy{directory: true, strict: true},
	}
	recipient, _, err := selectSetupPermissionRepairRecipient(context.Background(), []*setupPermissionRepairNode{node}, permissionRepairPersonalFixture, sid, func(string) (string, uint32, error) {
		t.Fatal("the retained service identity was mistaken for a personal recipient")
		return "", 0, errors.New("unexpected personal recipient lookup")
	})
	if !errors.Is(err, ErrNoSetupPermissionRepair) || recipient != "" {
		t.Fatalf("clean retained authority was treated as needing permission repair: recipient=%q err=%v", recipient, err)
	}
}

func TestClinicServiceSIDDoesNotBroadenRetainedACLAuthority(t *testing.T) {
	sid, _ := clinicServiceSID()
	for _, tc := range []struct {
		name string
		sddl string
	}{
		{"foreign service read access", "O:BAD:P(A;OICI;RC;;;OW)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;S-1-5-80-1-2-3-4-5)"},
		{"clinic may change immutable authority DACL", "O:BAD:P(A;OICI;RC;;;OW)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1600a9;;;S-1-5-80-4120785311-737203305-2518940607-3483738945-3838872138)"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sd := repairFixtureDescriptor(t, tc.sddl)
			if err := validateJournalFileDescriptor(sd, sid); err == nil {
				t.Fatal("untrusted immutable authority was accepted")
			}
			if _, _, err := filterSetupPermissionRepairDescriptor(sd, permissionRepairPersonalFixture, sid, permissionRepairPolicy{directory: true, strict: true}); err == nil {
				t.Fatal("permission repair adopted untrusted immutable authority")
			}
			if tc.name == "foreign service read access" {
				if err := validatePrivateDescriptor(sd); err == nil {
					t.Fatal("foreign service gained private directory authority")
				}
			}
		})
	}
}

func TestClinicServiceSIDMatchesNativeFixedNameIdentity(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	// showsid computes an identity without creating or changing a service.
	output, err := exec.CommandContext(ctx, filepath.Join(os.Getenv("SystemRoot"), "System32", "sc.exe"), "showsid", "PraxisRX").CombinedOutput()
	if err != nil {
		t.Fatalf("read-only native SID oracle failed: %v: %s", err, output)
	}
	identities := regexp.MustCompile(`\bS-1-5-80-(?:[0-9]+-){4}[0-9]+\b`).FindAllString(string(output), -1)
	if len(identities) != 1 {
		t.Fatalf("native SID oracle returned ambiguous identity: %s", output)
	}
	sid, err := clinicServiceSID()
	if err != nil || sid != identities[0] {
		t.Fatalf("expected clinic identity disagrees with Windows: sid=%q native=%q err=%v", sid, identities[0], err)
	}
	if _, _, _, err := windows.LookupSID("", `NT SERVICE\PraxisRX`); err != nil {
		t.Logf("name lookup unavailable while retained identity remains authenticated: %v", err)
	}
	if !strings.Contains(retainedClinicDirectorySDDL, ";;;"+sid+")") {
		t.Fatalf("native name-derived identity does not match the retained host ACE: %q", sid)
	}
}
