package setup

import (
	"context"
	"errors"
	"fmt"
)

type hostNetworkState struct {
	Before NetworkSnapshot `json:"before"`
	Phase  string          `json:"phase"`
}

// Optional effects keep synthetic/legacy installers free from native mutations.
type NetworkInstallationEffects interface{ SetupNetworkController() NetworkController }
type ClientPackageEffects interface {
	PublishClientPackage(context.Context, Plan) (string, error)
}

func validateHostNetworkState(p Plan, state *hostNetworkState) error {
	if state == nil {
		return nil
	}
	if p.Network == nil {
		return errors.New("network receipt has no matching host network plan")
	}
	if err := ValidateNetworkSnapshot(*p.Network, state.Before); err != nil {
		return err
	}
	switch state.Phase {
	case "captured", "applying", "applied", "restoring", "restored":
		return nil
	}
	return errors.New("host network receipt phase is invalid")
}

func networkControllerFor(fx Effects) (NetworkController, error) {
	provider, ok := fx.(NetworkInstallationEffects)
	if !ok || provider.SetupNetworkController() == nil {
		return nil, errors.New("selected host network cannot be configured by this installer")
	}
	return provider.SetupNetworkController(), nil
}

func applyHostNetwork(ctx context.Context, p Plan, j *journal, fx Effects, save func() error) (changed bool, err error) {
	if p.Network == nil {
		return false, nil
	}
	network, err := networkControllerFor(fx)
	if err != nil {
		return false, err
	}
	if err = validateHostNetworkState(p, j.Network); err != nil {
		return false, err
	}
	if err = prepareHostNetwork(ctx, p, j, fx, save); err != nil {
		return false, err
	}
	if j.Network.Phase == "applied" {
		return false, network.Verify(ctx, *p.Network, j.Network.Before)
	}
	if j.Network.Phase == "restoring" {
		if err = restoreHostNetwork(ctx, p, j, fx, save); err != nil {
			return false, err
		}
	}
	j.Network.Phase = "applying"
	if err = save(); err != nil {
		return false, err
	}
	// Intent is durable, so rollback is required even if the OS call fails midway.
	changed = true
	if err = network.Apply(ctx, *p.Network, j.Network.Before); err != nil {
		return changed, err
	}
	if err = network.Verify(ctx, *p.Network, j.Network.Before); err != nil {
		return changed, err
	}
	j.Network.Phase = "applied"
	return changed, save()
}

func prepareHostNetwork(ctx context.Context, p Plan, j *journal, fx Effects, save func() error) error {
	if p.Network == nil {
		return nil
	}
	if err := validateHostNetworkState(p, j.Network); err != nil {
		return err
	}
	if j.Network != nil {
		return nil
	}
	network, err := networkControllerFor(fx)
	if err != nil {
		return err
	}
	before, err := network.Capture(ctx, p.Network.AdapterGUID)
	if err != nil {
		return err
	}
	if err = ValidateNetworkSnapshot(*p.Network, before); err != nil {
		return err
	}
	if before.Category == "Public" && !p.Network.MakePrivate {
		return errors.New("selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network")
	}
	j.Network = &hostNetworkState{Before: before, Phase: "captured"}
	return save()
}

func restoreHostNetwork(ctx context.Context, p Plan, j *journal, fx Effects, save func() error) error {
	if p.Network == nil || j.Network == nil || j.Network.Phase == "restored" {
		return nil
	}
	network, err := networkControllerFor(fx)
	if err != nil {
		return err
	}
	if err = validateHostNetworkState(p, j.Network); err != nil {
		return err
	}
	j.Network.Phase = "restoring"
	if err = save(); err != nil {
		return err
	}
	if err = network.Restore(ctx, *p.Network, j.Network.Before); err != nil {
		return fmt.Errorf("original network settings could not be restored safely: %w", err)
	}
	j.Network.Phase = "restored"
	return save()
}
