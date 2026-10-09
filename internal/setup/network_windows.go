//go:build windows

package setup

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

type NativeNetworkController struct{}

var _ NetworkController = NativeNetworkController{}

type networkBoundedOutput struct {
	bytes.Buffer
	overflow bool
}

func (b *networkBoundedOutput) Write(p []byte) (int, error) {
	n := len(p)
	remaining := (256 << 10) - b.Len()
	if n > remaining {
		b.overflow = true
	}
	if remaining > 0 {
		if len(p) > remaining {
			p = p[:remaining]
		}
		_, _ = b.Buffer.Write(p)
	}
	return n, nil
}
func nativeNetworkRun(ctx context.Context, script string, input []byte) ([]byte, error) {
	system, e := windows.GetSystemDirectory()
	if e != nil {
		return nil, e
	}
	var wow64 bool
	if e = windows.IsWow64Process(windows.CurrentProcess(), &wow64); e != nil {
		return nil, e
	}
	if wow64 {
		root, e := windows.GetWindowsDirectory()
		if e != nil {
			return nil, e
		}
		system = filepath.Join(root, "Sysnative")
	}
	cmd := exec.CommandContext(ctx, filepath.Join(system, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Stdin = bytes.NewReader(input)
	var out, failures networkBoundedOutput
	cmd.Stdout = &out
	cmd.Stderr = &failures
	if e = cmd.Run(); e != nil {
		return nil, fmt.Errorf("Windows network operation failed: %s: %w", strings.TrimSpace(failures.String()), e)
	}
	if out.overflow || failures.overflow {
		return nil, errors.New("Windows network output exceeds limit")
	}
	return bytes.TrimPrefix(out.Bytes(), []byte{0xef, 0xbb, 0xbf}), nil
}
func (NativeNetworkController) Capture(ctx context.Context, guid string) (NetworkSnapshot, error) {
	return (networkScriptController{run: nativeNetworkRun}).Capture(ctx, guid)
}
func (NativeNetworkController) Apply(ctx context.Context, p NetworkPlan, b NetworkSnapshot) error {
	return (networkScriptController{run: nativeNetworkRun}).Apply(ctx, p, b)
}
func (NativeNetworkController) Verify(ctx context.Context, p NetworkPlan, b NetworkSnapshot) error {
	return (networkScriptController{run: nativeNetworkRun}).Verify(ctx, p, b)
}
func (NativeNetworkController) Restore(ctx context.Context, p NetworkPlan, b NetworkSnapshot) error {
	return (networkScriptController{run: nativeNetworkRun}).Restore(ctx, p, b)
}
func DiscoverNetworkAdapters(ctx context.Context) ([]NetworkAdapter, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	out, e := (networkScriptController{run: nativeNetworkRun}).request(ctx, networkScriptRequest{Action: "discover"})
	if e != nil {
		return nil, e
	}
	return decodeNetworkAdapters(out)
}
