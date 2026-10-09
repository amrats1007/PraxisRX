package setup

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func hostNetworkFixture() *NetworkPlan {
	return &NetworkPlan{AdapterGUID: "12345678-1234-1234-1234-123456789abc", IPv4: "192.168.10.50", PrefixLength: 24, MakePrivate: true}
}

func hostNetworkBefore() NetworkSnapshot {
	return NetworkSnapshot{AdapterGUID: hostNetworkFixture().AdapterGUID, InterfaceIndex: 2, ProfileID: "fixture-profile", Category: "Private", DHCPEnabled: true, PersistentDHCPEnabled: true, DNSAutomatic: false, DNSServers: []string{"192.168.10.1"}}
}

func TestSelectedStaticHostAddressIsIncludedInCertificate(t *testing.T) {
	root := t.TempDir()
	p, err := NewPlan(Locations{ProgramFiles: filepath.Join(root, "program"), ProgramData: filepath.Join(root, "data")}, Options{LAN: true, Hostname: "HOST", Network: hostNetworkFixture()})
	if err != nil {
		t.Fatal(err)
	}
	if p.Network == nil || !strings.Contains(strings.Join(p.SANs, ","), "192.168.10.50") {
		t.Fatalf("selected address absent: %+v", p)
	}
	_, err = NewPlan(Locations{ProgramFiles: filepath.Join(root, "program"), ProgramData: filepath.Join(root, "data")}, Options{Network: hostNetworkFixture()})
	if err == nil {
		t.Fatal("local mode accepted adapter changes")
	}
}

type hostNetworkTestController struct {
	plan              Plan
	before            NetworkSnapshot
	applied, restored bool
	fail              bool
}

func (f *hostNetworkTestController) Capture(context.Context, string) (NetworkSnapshot, error) {
	return f.before, nil
}
func (f *hostNetworkTestController) Apply(_ context.Context, p NetworkPlan, before NetworkSnapshot) error {
	j, err := readJournal(f.plan.JournalFile)
	if err != nil || j.Network == nil || j.Network.Phase != "applying" || j.Network.Before.AdapterGUID != p.AdapterGUID {
		return errors.New("network mutation lacked durable original state and intent")
	}
	f.applied = true
	if f.fail {
		return errors.New("injected adapter mutation failed")
	}
	return nil
}
func (f *hostNetworkTestController) Verify(context.Context, NetworkPlan, NetworkSnapshot) error {
	if !f.applied {
		return errors.New("not applied")
	}
	return nil
}
func (f *hostNetworkTestController) Restore(context.Context, NetworkPlan, NetworkSnapshot) error {
	f.restored, f.applied = true, false
	return nil
}

type hostNetworkTestEffects struct {
	*testEffects
	network *hostNetworkTestController
}

type networkCommitFailureEffects struct {
	*hostNetworkTestEffects
	failed bool
}

func (f *networkCommitFailureEffects) CheckPublicationPath(ctx context.Context, p Plan, path string) error {
	if path == p.JournalFile && !f.failed {
		entries, _ := os.ReadDir(p.ConfigDir)
		for _, entry := range entries {
			if !strings.HasSuffix(entry.Name(), ".pending") {
				continue
			}
			b, _ := os.ReadFile(filepath.Join(p.ConfigDir, entry.Name()))
			var candidate journal
			if json.Unmarshal(b, &candidate) == nil && candidate.Complete {
				f.failed = true
				return errors.New("injected completion publication failure")
			}
		}
	}
	return f.testEffects.CheckPublicationPath(ctx, p, path)
}

func TestCompletionPublicationFailureRetainsReadableRestoredNetworkJournal(t *testing.T) {
	p := testPlan(t)
	p.LAN = true
	p.Runtime.Listen = ":8443"
	p.Network = hostNetworkFixture()
	p.SANs = append(p.SANs, p.Network.IPv4)
	f := &networkCommitFailureEffects{hostNetworkTestEffects: &hostNetworkTestEffects{testEffects: &testEffects{}, network: &hostNetworkTestController{plan: p, before: hostNetworkBefore()}}}
	_, err := Install(context.Background(), p, testPayload(t), strings.Repeat("s", 20), f, nil)
	if err == nil || !f.failed {
		t.Fatalf("completion failure not injected: %v", err)
	}
	j, err := readJournal(p.JournalFile)
	if err != nil || j.Complete || j.Network == nil || j.Network.Phase != "restored" {
		t.Fatalf("completion rollback left unreadable authority: %+v %v", j.Network, err)
	}
	if _, err = Install(context.Background(), p, testPayload(t), strings.Repeat("s", 20), f, nil); err != nil {
		t.Fatalf("failed completion cannot resume: %v", err)
	}
}

func (f *hostNetworkTestEffects) SetupNetworkController() NetworkController { return f.network }

func TestHostNetworkIntentPrecedesEffectAndFailureRestoresOriginal(t *testing.T) {
	p := testPlan(t)
	p.LAN, p.Runtime.Listen, p.Network = true, ":8443", hostNetworkFixture()
	p.SANs = append(p.SANs, p.Network.IPv4)
	f := &hostNetworkTestEffects{testEffects: &testEffects{}, network: &hostNetworkTestController{plan: p, before: hostNetworkBefore(), fail: true}}
	_, err := Install(context.Background(), p, testPayload(t), strings.Repeat("s", 20), f, nil)
	if err == nil || !f.network.restored {
		t.Fatalf("failure did not restore adapter: %v %+v", err, f.network)
	}
	j, err := readJournal(p.JournalFile)
	if err != nil || j.Network == nil || j.Network.Phase != "restored" || j.Network.Before.DNSAutomatic {
		t.Fatalf("original DNS/receipt lost: %+v %v", j.Network, err)
	}
	if _, err := os.Stat(p.JournalFile); err != nil {
		t.Fatal(err)
	}
}

func TestPublicHostNetworkRequiresExplicitPrivateChoice(t *testing.T) {
	p := testPlan(t)
	p.LAN, p.Runtime.Listen, p.Network = true, ":8443", hostNetworkFixture()
	p.Network.MakePrivate = false
	before := hostNetworkBefore()
	before.Category = "Public"
	f := &hostNetworkTestEffects{testEffects: &testEffects{}, network: &hostNetworkTestController{plan: p, before: before}}
	_, err := Install(context.Background(), p, testPayload(t), strings.Repeat("s", 20), f, nil)
	if err == nil || f.network.applied {
		t.Fatalf("Public network silently changed or used: %v", err)
	}
	if len(f.commands) != 0 {
		t.Fatalf("network preflight happened after host initialization: %v", f.commands)
	}
}
