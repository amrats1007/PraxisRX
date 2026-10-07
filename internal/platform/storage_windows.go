//go:build windows

package platform

import (
	"context"
	"encoding/json"
	"fmt"
	"golang.org/x/sys/windows"
	"os"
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
	version := windows.RtlGetVersion()
	a := StorageAssessment{WindowsMajor: version.MajorVersion, WindowsMinor: version.MinorVersion, Build: version.BuildNumber}
	a.Edition, _, _ = windowsEdition() // A missing edition registry value does not change runtime compatibility.
	for i, path := range []string{c.DataDir, c.BackupDir} {
		caps, err := queryVolumeCapabilities(path)
		if err != nil {
			return a, err
		}
		volume := strings.ToUpper(filepath.VolumeName(caps.Root))
		disk, diskErr := volumeDisk(volume) // Physical layout is optional diagnostic information.
		protected, protectionKnown := false, false
		if c.RequireBitLocker {
			protected, err = queryBitLockerProtection(volume)
			if err != nil {
				return a, err
			}
			protectionKnown = true
		}
		if i == 0 {
			a.DataFileSystem, a.DataACLs, a.DataReadOnly = caps.FileSystem, caps.PersistentACLs, caps.ReadOnly
			a.DataDisk, a.DataDiskKnown = disk, diskErr == nil
			a.DataProtected, a.DataProtectionKnown = protected, protectionKnown
		} else {
			a.BackupFileSystem, a.BackupACLs, a.BackupReadOnly = caps.FileSystem, caps.PersistentACLs, caps.ReadOnly
			a.BackupDisk, a.BackupDiskKnown = disk, diskErr == nil
			a.BackupProtected, a.BackupProtectionKnown = protected, protectionKnown
		}
	}
	return a, a.Validate(c.RequireBitLocker)
}

type volumeCapabilities struct {
	Root, FileSystem         string
	PersistentACLs, ReadOnly bool
}

func queryVolumeCapabilities(path string) (volumeCapabilities, error) {
	var caps volumeCapabilities
	if !filepath.IsAbs(path) || !regexp.MustCompile(`^[A-Za-z]:$`).MatchString(filepath.VolumeName(path)) {
		return caps, fmt.Errorf("local Windows storage paths required")
	}
	if err := rejectSymlink(path); err != nil {
		return caps, err
	}
	// Resolve the actual volume from the nearest existing ancestor, including
	// first-run data/backup directories that have not yet been created.
	probe := filepath.Clean(path)
	for {
		_, err := os.Stat(probe)
		if err == nil {
			break
		}
		if !os.IsNotExist(err) || filepath.Dir(probe) == probe {
			return caps, fmt.Errorf("native local filesystem information unavailable")
		}
		probe = filepath.Dir(probe)
	}
	ptr, err := windows.UTF16PtrFromString(probe)
	if err != nil {
		return caps, err
	}
	root := make([]uint16, 32768)
	if err = windows.GetVolumePathName(ptr, &root[0], uint32(len(root))); err != nil {
		return caps, fmt.Errorf("native local volume information unavailable")
	}
	rootPtr := &root[0]
	switch windows.GetDriveType(rootPtr) {
	case windows.DRIVE_FIXED, windows.DRIVE_REMOVABLE, windows.DRIVE_RAMDISK:
	default:
		return caps, fmt.Errorf("data and backup repositories require local Windows filesystems")
	}
	fs := make([]uint16, 64)
	var flags uint32
	if err = windows.GetVolumeInformation(rootPtr, nil, 0, nil, nil, &flags, &fs[0], uint32(len(fs))); err != nil {
		return caps, fmt.Errorf("native local filesystem information unavailable")
	}
	caps.Root, caps.FileSystem = windows.UTF16ToString(root), windows.UTF16ToString(fs)
	caps.PersistentACLs, caps.ReadOnly = flags&windows.FILE_PERSISTENT_ACLS != 0, flags&windows.FILE_READ_ONLY_VOLUME != 0
	return caps, nil
}

func directoryACLsSupported(path string) (bool, error) {
	caps, err := queryVolumeCapabilities(path)
	return caps.PersistentACLs, err
}

func queryBitLockerProtection(volume string) (bool, error) {
	if !regexp.MustCompile(`^[A-Z]:$`).MatchString(volume) {
		return false, fmt.Errorf("BitLocker policy requires a verifiable local volume")
	}
	systemDir, err := windows.GetSystemDirectory()
	if err != nil {
		return false, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	script := `$ErrorActionPreference='Stop';$v=Get-WmiObject -Namespace 'root\CIMV2\Security\MicrosoftVolumeEncryption' -Class Win32_EncryptableVolume -Filter "DriveLetter='` + volume + `'" -Authentication PacketPrivacy;if($null -eq $v){exit 2};$p=$v.GetProtectionStatus();$e=$v.GetConversionStatus();if($p.ReturnValue -ne 0 -or $e.ReturnValue -ne 0){exit 3};@{protection=$p.ProtectionStatus;conversion=$e.ConversionStatus}|ConvertTo-Json -Compress`
	cmd := exec.CommandContext(ctx, filepath.Join(systemDir, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	out, err := cmd.Output()
	if err != nil {
		return false, fmt.Errorf("administrator storage guard could not query required BitLocker provider")
	}
	var state struct{ Protection, Conversion *uint32 }
	if json.Unmarshal(out, &state) != nil || state.Protection == nil || state.Conversion == nil {
		return false, fmt.Errorf("invalid BitLocker provider result")
	}
	return *state.Protection == 1 && *state.Conversion == 1, nil
}
