package setup

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
	"time"
)

func networkProfileWaitFixture() (NetworkPlan, NetworkSnapshot, NetworkSnapshot) {
	p, b := networkFixture()
	p.Gateway, p.MakePrivate = "192.168.50.1", true
	b.ProfileName = "Clinic"
	b.DNSAutomatic, b.DNSServers = false, []string{"192.168.50.1"}
	b.IPv4 = []NetworkAddress{{Address: "10.20.0.7", PrefixLength: 24, PrefixOrigin: "Manual", SuffixOrigin: "Manual", SkipAsSource: true}}
	b.PersistentIPv4 = append([]NetworkAddress(nil), b.IPv4...)
	current := requestedNetworkState(p, b)
	current.InterfaceIndex = 11
	// Automatic DNS ignores this observation for ownership, but the actual
	// captured value must survive the Expected boundary unchanged.
	current.DNSServers = []string{"192.168.50.53"}
	return p, b, current
}

type networkProfileWaitRecorder struct {
	captures  int
	mutations []networkScriptRequest
	onCapture func(int)
}

func networkProfileWaitController(t *testing.T, states ...NetworkSnapshot) (networkScriptController, *networkProfileWaitRecorder) {
	t.Helper()
	recorder := &networkProfileWaitRecorder{}
	controller := networkScriptController{run: func(ctx context.Context, script string, input []byte) ([]byte, error) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if script != networkPowerShellScript {
			t.Fatal("controller substituted variable executable script text")
		}
		var req networkScriptRequest
		if err := json.Unmarshal(input, &req); err != nil {
			t.Fatal(err)
		}
		if req.Action == "capture" {
			recorder.captures++
			index := recorder.captures - 1
			if index >= len(states) {
				index = len(states) - 1
			}
			if recorder.onCapture != nil {
				recorder.onCapture(recorder.captures)
			}
			return json.Marshal(states[index])
		}
		recorder.mutations = append(recorder.mutations, req)
		return []byte(`{}`), nil
	}}
	return controller, recorder
}

func TestNetworkProfileWaitRestoreRecapturesOriginalNameAndUsesActualExpected(t *testing.T) {
	p, b, settled := networkProfileWaitFixture()
	transient := settled
	transient.ProfileName, transient.InterfaceIndex = "Identifying...", 8
	beforeJSON, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	controller, recorder := networkProfileWaitController(t, transient, settled)
	if err := controller.Restore(context.Background(), p, b); err != nil {
		t.Fatalf("same adapter and CIM profile returning to its original name must allow guarded restoration: %v", err)
	}
	if recorder.captures != 2 || len(recorder.mutations) != 1 {
		t.Fatalf("expected a fresh settled capture before one restoration: captures=%d effects=%d", recorder.captures, len(recorder.mutations))
	}
	mutation := recorder.mutations[0]
	if mutation.Action != "restore" || !reflect.DeepEqual(mutation.Expected, settled) || !reflect.DeepEqual(mutation.Before, b) {
		t.Fatalf("restoration must carry the real final snapshot and protected original state: %+v", mutation)
	}
	afterJSON, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	if string(afterJSON) != string(beforeJSON) {
		t.Fatal("profile waiting mutated the protected original snapshot")
	}
}

func TestNetworkProfileWaitRestoreFastPathDoesNotWait(t *testing.T) {
	p, b, settled := networkProfileWaitFixture()
	controller, recorder := networkProfileWaitController(t, settled)
	if err := controller.Restore(context.Background(), p, b); err != nil {
		t.Fatal(err)
	}
	if recorder.captures != 1 || len(recorder.mutations) != 1 || !reflect.DeepEqual(recorder.mutations[0].Expected, settled) {
		t.Fatal("already matching profile must preserve the normal single-capture guarded path")
	}
}

func TestNetworkProfileWaitForeignNameHonorsCallerDeadlineWithoutEffects(t *testing.T) {
	p, b, current := networkProfileWaitFixture()
	current.ProfileName = "Other Clinic"
	controller, recorder := networkProfileWaitController(t, current)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Millisecond)
	defer cancel()
	started := time.Now()
	err := controller.Restore(ctx, p, b)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("permanently different name must expire under the caller's bounded context: %v", err)
	}
	if time.Since(started) > 2*time.Second || len(recorder.mutations) != 0 {
		t.Fatalf("profile deadline was not bounded or changed the OS: elapsed=%s effects=%d", time.Since(started), len(recorder.mutations))
	}
}

func TestNetworkProfileWaitCancellationRetainsSettings(t *testing.T) {
	p, b, current := networkProfileWaitFixture()
	current.ProfileName = "Identifying..."
	controller, recorder := networkProfileWaitController(t, current)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	recorder.onCapture = func(int) { cancel() }
	if err := controller.Restore(ctx, p, b); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation during profile settling must stop the guarded restoration: %v", err)
	}
	if len(recorder.mutations) != 0 {
		t.Fatal("canceled profile waiting changed network settings")
	}
}

func TestNetworkProfileWaitForeignOwnershipIsRejectedWithoutWaiting(t *testing.T) {
	for _, tc := range []struct {
		name string
		edit func(*NetworkSnapshot)
	}{
		{"adapter", func(s *NetworkSnapshot) { s.AdapterGUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }},
		{"CIM profile", func(s *NetworkSnapshot) { s.ProfileID = "foreign-profile" }},
		{"category", func(s *NetworkSnapshot) { s.Category = "DomainAuthenticated" }},
		{"manual address", func(s *NetworkSnapshot) {
			s.IPv4 = append(s.IPv4, NetworkAddress{Address: "10.9.9.9", PrefixLength: 24, PrefixOrigin: "Manual", SuffixOrigin: "Manual"})
		}},
		{"DNS", func(s *NetworkSnapshot) { s.DNSAutomatic = false; s.DNSServers = []string{"8.8.8.8"} }},
		{"route", func(s *NetworkSnapshot) { s.Gateways[0].Metric = 99 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b, current := networkProfileWaitFixture()
			current.ProfileName = "Identifying..."
			tc.edit(&current)
			controller, recorder := networkProfileWaitController(t, current)
			ctx, cancel := context.WithTimeout(context.Background(), time.Second)
			defer cancel()
			if err := controller.Restore(ctx, p, b); err == nil {
				t.Fatal("foreign ownership was accepted while the display name was transient")
			}
			if ctx.Err() != nil || recorder.captures != 1 || len(recorder.mutations) != 0 {
				t.Fatalf("an independent ownership conflict must fail immediately without effects: captures=%d effects=%d context=%v", recorder.captures, len(recorder.mutations), ctx.Err())
			}
		})
	}
}
