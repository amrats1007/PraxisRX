//go:build windows

package setup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"os"
	"path/filepath"
)

func (fx NativeEffects) PublishClientPackage(ctx context.Context, p Plan) (string, error) {
	if !p.LAN || fx.ClientPackageBuilder == nil {
		return "", nil
	}
	rootPath := filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt")
	pin, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: rootPath, Private: true}})
	if err != nil {
		return "", err
	}
	defer pin.Close()
	root, err := pin.ReadFile(ctx, rootPath, 1<<20)
	if err != nil {
		return "", err
	}
	if len(root) > 1<<20 {
		return "", errors.New("public clinic certificate exceeds package size limit")
	}
	data, err := fx.ClientPackageBuilder(ctx, p, root)
	if err != nil {
		return "", err
	}
	directory := filepath.Join(p.AppDir, "ClientSetup")
	if err = RejectReparse(directory); err != nil {
		return "", err
	}
	if err = platform.VerifySetupPublicationAuthority(p.Executable); err != nil {
		return "", err
	}
	if err = os.MkdirAll(directory, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(directory, "PraxisRX-Client-Package.zip")
	check := func(path string) error { return platform.VerifySetupPublicationAuthority(path) }
	if err = publishOwnedChecked(path, data, check); err != nil {
		return "", err
	}
	return path, nil
}
