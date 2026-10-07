package setup

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

// Existing test fixtures never touch Windows hosts. Native alias I/O is
// separately exercised against disposable files in lan_alias_windows_test.go.
func (*testEffects) EnsureLANAlias(context.Context, Plan) (bool, error) { return false, nil }
func (*testEffects) RemoveLANAlias(context.Context, Plan) error         { return nil }

type aliasInstallEffects struct {
	*testEffects
	alias, existingAlias, failAlias bool
	ensures, removes                int
}

func (f *aliasInstallEffects) EnsureLANAlias(_ context.Context, p Plan) (bool, error) {
	f.ensures++
	if !lanAliasApplies(p) {
		return false, nil
	}
	if !f.trusted {
		return false, errors.New("alias attempted before trusted HTTPS provisioning")
	}
	f.alias = true
	if f.failAlias {
		return !f.existingAlias, errors.New("synthetic alias cache failure after publication")
	}
	return !f.existingAlias, nil
}
func (f *aliasInstallEffects) RemoveLANAlias(context.Context, Plan) error {
	f.removes++
	f.alias = false
	return nil
}
func (f *aliasInstallEffects) WaitReady(ctx context.Context, p Plan) error {
	if lanAliasApplies(p) && !f.alias {
		return errors.New("PraxisRx alias is missing before browser readiness")
	}
	return f.testEffects.WaitReady(ctx, p)
}

func lanInstallPlan(t *testing.T) Plan {
	t.Helper()
	p := testPlan(t)
	p, err := NewPlan(Locations{ProgramFiles: filepath.Dir(p.AppDir), ProgramData: filepath.Dir(filepath.Dir(p.ConfigDir))}, Options{LAN: true, Hostname: "DOCTOR-PC", LANIPs: []string{"192.168.1.50"}})
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLANInstallPreparesPraxisRxAliasBeforeOpeningBrowser(t *testing.T) {
	p := lanInstallPlan(t)
	f := &aliasInstallEffects{testEffects: &testEffects{}}
	result, err := Install(context.Background(), p, testPayload(t), "synthetic recovery phrase", f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Origin != "https://PraxisRx:8443" || f.ensures != 1 || f.removes != 0 || !f.alias {
		t.Fatal("LAN setup did not retain its new browser alias")
	}
}

func TestLANFailureRemovesOnlyAliasCreatedByCurrentAttempt(t *testing.T) {
	for _, test := range []struct {
		name     string
		existing bool
		failAdd  bool
	}{
		{"readiness after new alias", false, false},
		{"readiness after retained alias", true, false},
		{"error after new alias publication", false, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			f := &aliasInstallEffects{testEffects: &testEffects{failReady: true}, existingAlias: test.existing, failAlias: test.failAdd}
			_, err := Install(context.Background(), lanInstallPlan(t), testPayload(t), "synthetic recovery phrase", f, nil)
			if err == nil || f.ensures != 1 {
				t.Fatal("failure scenario did not reach alias setup")
			}
			if test.existing {
				if f.removes != 0 || !f.alias {
					t.Fatal("retained alias was removed")
				}
			} else if f.removes != 1 || f.alias {
				t.Fatal("new failed alias was not rolled back")
			}
		})
	}
}

func TestLocalAndLegacyLANInstallDoNotEditPraxisRxAlias(t *testing.T) {
	for _, lan := range []bool{false, true} {
		p := testPlan(t)
		if lan {
			p = lanInstallPlan(t)
			p.Runtime.LANOrigin = "https://LEGACY-PC:8443"
			p.SANs = []string{"LEGACY-PC"}
		}
		f := &aliasInstallEffects{testEffects: &testEffects{}}
		if _, err := Install(context.Background(), p, testPayload(t), "synthetic recovery phrase", f, nil); err != nil {
			t.Fatal(err)
		}
		if f.ensures != 0 || f.removes != 0 {
			t.Fatal("local/legacy plan unexpectedly changed name resolution")
		}
	}
}
