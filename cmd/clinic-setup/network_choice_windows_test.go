//go:build windows

package main

import (
	"errors"
	"path/filepath"
	"reflect"
	"runtime"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestLANChoiceSurvivesNetworkDiscoveryFailure(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	setChecked(w.controls[controlLAN], true)
	setChecked(w.controls[controlLocal], false)
	reported := 0
	w.chooseHostNetwork(func(owner *wizard, current *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		if owner != w || current != nil {
			t.Fatal("network discovery received the wrong wizard state")
		}
		return nil, false, errors.New("fixture IPv4 discovery failure")
	}, func(hwnd uintptr, detail string) {
		if hwnd != w.window || detail != "fixture IPv4 discovery failure" {
			t.Fatal("network discovery diagnostic was lost")
		}
		reported++
	})
	if !checked(w.controls[controlLAN]) || checked(w.controls[controlLocal]) {
		t.Fatal("network discovery failure changed the selected LAN mode to local-only")
	}
	if reported != 1 || w.network != nil || w.busy {
		t.Fatal("failed discovery published network settings or started installation")
	}
}

func TestLANChoiceStillHandlesExplicitNetworkDialogCancellation(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "en", false)
	setChecked(w.controls[controlLAN], true)
	setChecked(w.controls[controlLocal], false)
	w.chooseHostNetwork(func(*wizard, *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		return nil, false, nil
	}, func(uintptr, string) { t.Fatal("explicit cancellation reported an error") })
	if checked(w.controls[controlLAN]) || !checked(w.controls[controlLocal]) || w.network != nil {
		t.Fatal("explicit cancellation no longer returns to local-only mode")
	}
}

func TestLANChoicePublishesOnlyAcceptedNetworkSettings(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "en", false)
	setChecked(w.controls[controlLAN], true)
	setChecked(w.controls[controlLocal], false)
	selected := &setup.NetworkPlan{AdapterGUID: "12345678-1234-1234-1234-123456789abc", IPv4: "192.168.10.50", PrefixLength: 24}
	w.chooseHostNetwork(func(*wizard, *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		return selected, true, nil
	}, func(uintptr, string) { t.Fatal("valid selection reported an error") })
	if !checked(w.controls[controlLAN]) || checked(w.controls[controlLocal]) || w.network != selected {
		t.Fatal("accepted clinic network settings were not retained")
	}
}

func TestStartRequiresNetworkSettingsAfterDiscoveryFailure(t *testing.T) {
	for _, cancelled := range []bool{false, true} {
		t.Run(map[bool]string{false: "failed-rediscovery", true: "cancelled-rediscovery"}[cancelled], func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			w := errorDialogTestOwner(t, "ar", false)
			base := t.TempDir()
			w.locations = setup.Locations{ProgramFiles: filepath.Join(base, "program"), ProgramData: filepath.Join(base, "data")}
			setChecked(w.controls[controlLAN], true)
			setChecked(w.controls[controlLocal], false)
			before := w.plan
			w.result = setup.Result{BootstrapToken: "fixture token"}
			selected, reported := 0, 0
			w.startWithNetworkSelection(func(owner *wizard, current *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
				selected++
				if owner != w || current != nil {
					t.Fatal("missing network settings were not rediscovered")
				}
				if cancelled {
					return nil, false, nil
				}
				return nil, false, errors.New("fixture IPv4 discovery failure")
			}, func(uintptr, string) { reported++ })
			wantReported := 1
			if cancelled {
				wantReported = 0
			}
			if selected != 1 || reported != wantReported || w.network != nil || w.busy || !reflect.DeepEqual(w.plan, before) || w.result.BootstrapToken != "fixture token" {
				t.Fatal("LAN installation proceeded without accepted network settings")
			}
			if !checked(w.controls[controlLAN]) || checked(w.controls[controlLocal]) {
				t.Fatal("retry changed the user's selected operating mode")
			}
		})
	}
}
