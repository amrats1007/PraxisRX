//go:build windows

package clientsetup

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/pem"
	"errors"

	"github.com/misktech/praxisrx/internal/setup"
)

func validateHostClientRemovalRoots(host, client []byte) error {
	hostBlock, hostRest := pem.Decode(host)
	clientBlock, clientRest := pem.Decode(client)
	if hostBlock == nil || clientBlock == nil || hostBlock.Type != "CERTIFICATE" || clientBlock.Type != "CERTIFICATE" || len(bytes.TrimSpace(hostRest)) != 0 || len(bytes.TrimSpace(clientRest)) != 0 {
		return errors.New("clinic host role detected; client removal refused")
	}
	hostCA, err := x509.ParseCertificate(hostBlock.Bytes)
	if err != nil || !hostCA.IsCA || hostCA.CheckSignatureFrom(hostCA) != nil || bytes.Equal(hostBlock.Bytes, clientBlock.Bytes) {
		return errors.New("clinic host role detected; client removal refused")
	}
	return nil
}

// An incomplete host with no services can retain its clinic files while an
// older, unrelated client is removed. A shared CA or network plan still blocks
// this path; normal client installation and adoption remain forbidden on hosts.
func (n *Native) BeginHostClientRemoval(ctx context.Context, r *Receipt) (func(), error) {
	if r == nil || r.Network != nil {
		return nil, errors.New("clinic host role detected; client removal refused")
	}
	root, release, err := setup.GuardIncompleteHostClientRemoval(ctx)
	if err != nil {
		return nil, err
	}
	if err = validateHostClientRemovalRoots(root, r.Root); err != nil {
		release()
		return nil, err
	}
	return release, nil
}
