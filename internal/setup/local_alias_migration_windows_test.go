//go:build windows

package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

// Optional release contract check: only temporary development storage is used.
// It runs no service, hosts, trust-store, firewall or shortcut operations.
func TestNativeLocalAliasTLSContractWithExistingRelease(t *testing.T) {
	executable := os.Getenv("PRAXISRX_TEST_SERVER")
	if executable == "" {
		t.Skip("set PRAXISRX_TEST_SERVER to verify the unchanged release CLI")
	}
	if !filepath.IsAbs(executable) {
		t.Fatal("release executable must be absolute")
	}
	p := testPlan(t)
	p.Executable = executable
	p.Runtime.LANOrigin = "https://localhost:8443"
	p.Runtime.Development = true
	p.SANs = nil
	for _, dir := range []string{p.ConfigDir, filepath.Dir(p.RecoveryFile)} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	raw, _ := json.Marshal(p.Runtime)
	if err := os.WriteFile(p.ConfigFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	fx := NativeEffects{}
	if err := fx.RunServer(ctx, p, []string{"tls", "--config", p.ConfigFile}, ""); err != nil {
		t.Fatal(err)
	}
	if err := fx.RunServer(ctx, p, []string{"init", "--config", p.ConfigFile, "--out", p.RecoveryFile}, "synthetic release contract recovery phrase"); err != nil {
		t.Fatal(err)
	}
	target := p
	target.Runtime.LANOrigin = "https://PraxisRX:8443"
	target.SANs = []string{"PraxisRX"}
	if ready, err := fx.VerifyLocalAliasTLS(ctx, p, target); err != nil || ready {
		t.Fatalf("legacy TLS did not validate with missing alias SAN: %v", err)
	}
	paths := []string{filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt"), filepath.Join(p.Runtime.StateDir, "keys", "runtime.key"), filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg"), p.RecoveryFile, filepath.Join(p.Runtime.StateDir, "bootstrap.token")}
	retained := map[string][]byte{}
	for _, path := range paths {
		content, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		retained[path] = content
	}
	lock, err := platform.AcquireInstanceLock(p.Runtime.DataDir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := fx.VerifyLocalAliasTLS(ctx, p, target); err == nil {
		lock.Close()
		t.Fatal("real TLS CLI bypassed the active instance lock")
	}
	if err := lock.Close(); err != nil {
		t.Fatal(err)
	}
	if err := fx.RunServer(ctx, p, []string{"tls-renew", "--config", p.ConfigFile, "--san", "PraxisRX"}, ""); err != nil {
		t.Fatal(err)
	}
	if ready, err := fx.VerifyLocalAliasTLS(ctx, p, target); err != nil || !ready {
		t.Fatalf("real renewed HTTPS did not support PraxisRX: %v", err)
	}
	aliasRuntime, _ := json.Marshal(target.Runtime)
	if err := os.WriteFile(p.ConfigFile, aliasRuntime, 0600); err != nil {
		t.Fatal(err)
	}
	if ready, err := fx.VerifyLocalAliasTLS(ctx, p, target); err != nil || !ready {
		t.Fatalf("existing CLI did not validate the new runtime origin: %v", err)
	}
	for path, content := range retained {
		after, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(content, after) {
			t.Fatalf("real alias renewal changed retained authority: %s", path)
		}
	}
}

func TestLocalShortcutAuthorityAcceptsOnlyVerifiedCurrentAdministrator(t *testing.T) {
	admin, err := windows.StringToSid("S-1-5-21-100-200-300-1001")
	if err != nil {
		t.Fatal(err)
	}
	foreign := "S-1-5-21-100-200-300-1002"
	for _, sddl := range []string{
		"O:SYD:AI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;ID;DTSD;;;" + admin.String() + ")(A;OICI;FRFX;;;BU)",
		"O:" + admin.String() + "D:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;DTSD;;;" + admin.String() + ")(A;ID;FRFX;;;BU)",
	} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if err = validateLocalShortcutDescriptor(sd, admin); err != nil {
			t.Fatalf("normal shortcut administrator authority rejected: %v", err)
		}
		if validateLocalShortcutDescriptor(sd, nil) == nil {
			t.Fatal("unverified current user write/delete authority was trusted")
		}
	}
	for _, sddl := range []string{
		"O:SYD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;DTSD;;;" + foreign + ")",
		"O:" + foreign + "D:P(A;;FA;;;SY)(A;;FA;;;BA)",
		"O:SYD:P(A;;FA;;;SY)(A;;WD;;;BU)",
		"O:SYD:P(A;;FA;;;SY)(A;;DC;;;WD)",
	} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if validateLocalShortcutDescriptor(sd, admin) == nil {
			t.Fatal("foreign principal shortcut mutation was trusted")
		}
	}
}

func TestShortcutAdministratorSIDComesFromEnabledElevatedToken(t *testing.T) {
	token := windows.GetCurrentProcessToken()
	user, err := token.GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	group, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		t.Fatal(err)
	}
	enabled, err := windows.Token(0).IsMember(group)
	if err != nil {
		t.Fatal(err)
	}
	trusted, err := currentShortcutAdministratorSID()
	if user.User.Sid.String() == "S-1-5-18" || (token.IsElevated() && enabled) {
		if err != nil || trusted == nil || !trusted.Equals(user.User.Sid) {
			t.Fatalf("verified current administrator identity was not retained: %v", err)
		}
	} else if err == nil || trusted != nil {
		t.Fatal("a non-elevated or disabled administrator SID was trusted")
	}
}

func TestPinnedLocalShortcutMigrationWithAdministratorDescriptor(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	admin := user.User.Sid
	dir := filepath.Join(t.TempDir(), "shortcuts")
	if err = os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	sd, err := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FRFX;;;BU)(A;OICI;FA;;;" + admin.String() + ")")
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	p := testPlan(t)
	p.Runtime.LANOrigin = "https://localhost:8443"
	p.SANs = nil
	target := p
	target.Runtime.LANOrigin = "https://PraxisRX:8443"
	target.SANs = []string{"PraxisRX"}
	path := filepath.Join(dir, "PraxisRX.url")
	if err = os.WriteFile(path, localAliasShortcutBytes(p.Runtime.LANOrigin), 0600); err != nil {
		t.Fatal(err)
	}
	file, err := openPinnedHosts(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	if err = updatePinnedLocalShortcut(context.Background(), file, dir, p, target, admin); err != nil {
		file.Close()
		t.Fatal(err)
	}
	file.Close()
	actual, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(actual, localAliasShortcutBytes(target.Runtime.LANOrigin)) {
		t.Fatal("pinned shortcut was not updated to branded origin")
	}
	foreign := []byte("[InternetShortcut]\r\nURL=https://foreign.example/\r\n")
	if err = os.WriteFile(path, foreign, 0600); err != nil {
		t.Fatal(err)
	}
	file, err = openPinnedHosts(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	if err = updatePinnedLocalShortcut(context.Background(), file, dir, p, target, admin); err == nil {
		file.Close()
		t.Fatal("pinned foreign shortcut was replaced")
	}
	file.Close()
	actual, err = os.ReadFile(path)
	if err != nil || !bytes.Equal(actual, foreign) {
		t.Fatal("foreign shortcut bytes were changed")
	}
}
