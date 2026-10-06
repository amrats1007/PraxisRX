//go:build windows

package platform

import (
	"context"
	"encoding/json"
	"fmt"
	"golang.org/x/sys/windows"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

func elevatedProcess() bool {
	token := windows.GetCurrentProcessToken()
	if token.IsElevated() {
		return true
	}
	user, err := token.GetTokenUser()
	return err == nil && user.User.Sid.String() == "S-1-5-18"
}
func probeStorageDirect(c Runtime) (StorageAssessment, error) {
	var a StorageAssessment
	var err error
	a.Edition, a.Build, err = windowsEdition()
	if err != nil {
		return a, err
	}
	volumes := []string{strings.ToUpper(filepath.VolumeName(c.DataDir)), strings.ToUpper(filepath.VolumeName(c.BackupDir))}
	for i, volume := range volumes {
		if !regexp.MustCompile(`^[A-Z]:$`).MatchString(volume) {
			return a, fmt.Errorf("local Windows drive-letter volumes required")
		}
		root, e := windows.UTF16PtrFromString(volume + `\`)
		if e != nil {
			return a, e
		}
		fs := make([]uint16, 32)
		if e = windows.GetVolumeInformation(root, nil, 0, nil, nil, nil, &fs[0], uint32(len(fs))); e != nil {
			return a, fmt.Errorf("native local filesystem information unavailable")
		}
		if i == 0 {
			a.DataFileSystem = windows.UTF16ToString(fs)
		} else {
			a.BackupFileSystem = windows.UTF16ToString(fs)
		}
		disk, err := volumeDisk(volume)
		if err != nil {
			return a, fmt.Errorf("physical device identity cannot be verified")
		}
		systemDir, err := windows.GetSystemDirectory()
		if err != nil {
			return a, err
		}
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		script := `$ErrorActionPreference='Stop';$v=Get-WmiObject -Namespace 'root\CIMV2\Security\MicrosoftVolumeEncryption' -Class Win32_EncryptableVolume -Filter "DriveLetter='` + volume + `'" -Authentication PacketPrivacy;if($null -eq $v){exit 2};$p=$v.GetProtectionStatus();$e=$v.GetConversionStatus();if($p.ReturnValue -ne 0 -or $e.ReturnValue -ne 0){exit 3};@{protection=$p.ProtectionStatus;conversion=$e.ConversionStatus}|ConvertTo-Json -Compress`
		cmd := exec.CommandContext(ctx, filepath.Join(systemDir, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		out, e := cmd.Output()
		cancel()
		if e != nil {
			return a, fmt.Errorf("administrator storage guard could not query BitLocker provider")
		}
		var state struct {
			Protection uint32 `json:"protection"`
			Conversion uint32 `json:"conversion"`
		}
		if json.Unmarshal(out, &state) != nil {
			return a, fmt.Errorf("invalid BitLocker provider result")
		}
		protected := state.Protection == 1 && state.Conversion == 1
		if i == 0 {
			a.DataDisk = disk
			a.DataProtected = protected
		} else {
			a.BackupDisk = disk
			a.BackupProtected = protected
		}
	}
	return a, nil
}
