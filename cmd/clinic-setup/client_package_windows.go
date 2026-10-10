//go:build windows

package main

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/setup"
	"net"
)

func buildHostClientPackage(ctx context.Context, p setup.Plan, root []byte) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	var adapters []setup.NetworkAdapter
	if p.Network == nil {
		var err error
		adapters, err = setup.DiscoverNetworkAdapters(ctx)
		if err != nil {
			return nil, fmt.Errorf("inspect current clinic adapter before creating the client package: %w", err)
		}
	}
	ip, prefix, err := hostClientPackageNetwork(p, adapters)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(root)
	if block == nil {
		return nil, errors.New("clinic public certificate is invalid")
	}
	if _, err := x509.ParseCertificate(block.Bytes); err != nil {
		return nil, err
	}
	digest := sha256.Sum256(block.Bytes)
	x86, x64, err := bundledClientExecutables()
	if err != nil {
		return nil, err
	}
	return clientkit.BuildPackage(clientkit.Manifest{Version: 1, Origin: setup.DisplayOrigin(p.Runtime.LANOrigin), HostIPv4: ip, PrefixLength: prefix, RootSHA256: hex.EncodeToString(digest[:])}, root, x86, x64)
}

func hostClientPackageNetwork(p setup.Plan, adapters []setup.NetworkAdapter) (string, int, error) {
	if p.Network != nil {
		if err := p.Network.Validate(); err != nil {
			return "", 0, err
		}
		return p.Network.IPv4, p.Network.PrefixLength, nil
	}
	certified := map[string]bool{}
	for _, san := range p.SANs {
		if ip := net.ParseIP(san); ip != nil && ip.To4() != nil {
			certified[ip.String()] = true
		}
	}
	ip, prefix, matches := "", 0, 0
	for _, adapter := range adapters {
		if adapter.Status != "Up" {
			continue
		}
		for _, address := range adapter.Snapshot.IPv4 {
			if !certified[address.Address] {
				continue
			}
			candidate := setup.NetworkPlan{AdapterGUID: adapter.GUID, IPv4: address.Address, PrefixLength: address.PrefixLength}
			if candidate.Validate() != nil {
				continue
			}
			ip, prefix = address.Address, address.PrefixLength
			matches++
		}
	}
	if matches != 1 {
		return "", 0, errors.New("cannot identify one current clinic adapter/address from the installed certificate; review connected adapters and their IPv4/prefix, resolve missing or multiple matches, then retry client package creation")
	}
	return ip, prefix, nil
}
