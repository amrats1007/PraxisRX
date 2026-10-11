//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"reflect"
)

type hostNetworkRemovalEvidence struct {
	Request NetworkPlan
	Before  NetworkSnapshot
}

func decodeHostNetworkRemovalEvidence(p Plan, raw string) (hostNetworkRemovalEvidence, error) {
	var evidence hostNetworkRemovalEvidence
	if len(raw) > 256<<10 || decodeRepairJSON([]byte(raw), &evidence, true) != nil {
		return evidence, errors.New("host network removal evidence is invalid")
	}
	if p.Network == nil || !p.LAN || !reflect.DeepEqual(evidence.Request, *p.Network) {
		return evidence, errors.New("host network removal request differs from the owned host plan")
	}
	return evidence, ValidateNetworkSnapshot(evidence.Request, evidence.Before)
}

func (a *nativeUninstallArtifacts) captureNetwork(ctx context.Context, p Plan, retry *artifactRetry) error {
	if p.Network == nil {
		return nil
	}
	var evidence hostNetworkRemovalEvidence
	var artifact uninstallArtifactEvidence
	if retry != nil {
		artifact = retry.e
		var err error
		evidence, err = decodeHostNetworkRemovalEvidence(p, artifact.Evidence)
		if err != nil {
			return err
		}
		if artifact.Path != p.Network.AdapterGUID || artifact.Origin != p.Runtime.LANOrigin || artifact.Name != "network:restore original clinic adapter settings" {
			return errors.New("host network removal identity differs")
		}
	} else {
		pin, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p.JournalFile, Private: true}})
		if err != nil {
			return err
		}
		a.networkJournalPin = pin
		a.closers = append(a.closers, pin.Close)
		data, err := pin.ReadFile(ctx, p.JournalFile, 1<<20)
		if err != nil {
			return err
		}
		var j journal
		if decodeRepairJSON(data, &j, true) != nil || !reflect.DeepEqual(j.Plan, p) || j.Network == nil || j.Network.Phase != "applied" {
			return errors.New("complete host network has no matching applied receipt")
		}
		if err = validateHostNetworkState(p, j.Network); err != nil {
			return err
		}
		evidence = hostNetworkRemovalEvidence{Request: *p.Network, Before: j.Network.Before}
		raw, err := json.Marshal(evidence)
		if err != nil {
			return err
		}
		artifact = uninstallArtifactEvidence{Name: "network:restore original clinic adapter settings", Kind: "network", Path: p.Network.AdapterGUID, Origin: p.Runtime.LANOrigin, Evidence: string(raw)}
	}
	network := NativeNetworkController{}
	if retry == nil || !retry.m.Done[artifact.Name] {
		current, err := network.Capture(ctx, p.Network.AdapterGUID)
		if err != nil {
			return err
		}
		if err = networkRestoreAllowed(evidence.Request, evidence.Before, current); err != nil {
			if retry != nil {
				return err
			}
			a.retained = append(a.retained, "network settings changed after setup; retained: "+err.Error())
			return nil
		}
	}
	a.evidence = append(a.evidence, artifact)
	a.summary = append(a.summary, fmt.Sprintf("original network settings for clinic adapter %s (%s)", p.Network.AdapterGUID, p.Network.IPv4))
	a.effects = append(a.effects, uninstallEffect{Name: artifact.Name, Apply: func(ctx context.Context) error { return network.Restore(ctx, evidence.Request, evidence.Before) }})
	return nil
}
