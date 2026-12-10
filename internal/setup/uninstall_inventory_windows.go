//go:build windows

package setup

import (
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"path/filepath"
	"regexp"
	"strings"
)

var uninstallUUID = `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`

func validateUninstallInventory(p Plan, entries []platform.UninstallEntry) error {
	for _, entry := range entries {
		if !uninstallOwnedObject(p, entry) {
			return fmt.Errorf("full uninstall refuses an unrecognized object; preserve it or move it after review: %s", entry.Path)
		}
	}
	return nil
}
func uninstallOwnedObject(p Plan, e platform.UninstallEntry) bool {
	path := filepath.Clean(e.Path)
	rel := func(root string) (string, bool) {
		r, err := filepath.Rel(root, path)
		if err != nil || r == ".." || strings.HasPrefix(r, ".."+string(filepath.Separator)) {
			return "", false
		}
		return strings.ToLower(filepath.ToSlash(r)), true
	}
	match := func(pattern, value string) bool {
		return regexp.MustCompile("^(?:" + pattern + ")$").MatchString(value)
	}
	if r, ok := rel(p.AppDir); ok {
		if e.Directory {
			return r == "." || r == "clientsetup"
		}
		return r == "clinic-server.exe" || r == "release.json" || r == "third-party-notices.txt" || r == "clientsetup/praxisrx-client-package.zip" || match(`clinic-server\.exe\.rollback-[A-Za-z0-9._-]+|\.setup-[0-9]+\.pending|clientsetup/\.setup-[0-9]+\.pending`, r)
	}
	if r, ok := rel(p.Runtime.DataDir); ok {
		if e.Directory {
			return r == "." || r == "blobs" || r == "logs" || r == "migration-backups"
		}
		if r == ".instance.lock" || r == "installation.marker" || r == "clinic.db" || r == "clinic.db-wal" || r == "clinic.db-shm" || r == "clinic.db-journal" {
			return true
		}
		// The store creates this snapshot before migrating measurement settings,
		// independently of installer update history. Keep its scope producer-specific.
		if match(`migration-backups/before-system-measurements-[0-9]+\.db`, r) {
			return true
		}
		return match(`blobs/`+uninstallUUID+`\.blob|blobs/\.`+uninstallUUID+`\.pending|\.snapshot-`+uninstallUUID+`\.db(?:-wal|-shm|-journal)?|logs/service\.log(?:\.(?:[1-9]|1[0-9]|20))?`, r)
	}
	if r, ok := rel(p.Runtime.BackupDir); ok {
		if e.Directory {
			return r == "." || r == "snapshots" || r == "objects"
		}
		return r == ".praxisrx-owner" || r == "catalog.enc" || r == "cloud.enc" || match(`snapshots/`+uninstallUUID+`\.enc|objects/[0-9a-f]{64}\.blob|(?:catalog|cloud)\.enc\.`+uninstallUUID+`\.tmp`, r)
	}
	if r, ok := rel(p.Runtime.StateDir); ok {
		if e.Directory {
			return r == "." || r == "keys" || r == "tls" || r == "tunnel" || match(`\.tls-renew-[0-9]+(?:\.old)?`, r)
		}
		if r == "bootstrap.token" || match(`keys/(?:runtime\.key|backup\.key|recovery\.pkg|recovery\.tag)|tls/(?:root-ca\.crt|server\.crt|server\.key|state\.json|renewal\.json|\.tls-renew-[0-9a-f]{32}\.(?:crt|state)\.pending)|\.tls-renew-[0-9]+(?:\.old)?/(?:root-ca\.crt|server\.crt|server\.key|state\.json)`, r) {
			return true
		}
		// Internet access keeps its host-bound token and verified connector here.
		return match(`tunnel/(?:token\.dpapi|cloudflared-[0-9a-f]{64}\.exe|\.(?:token|cloudflared)-`+uninstallUUID+`\.pending)`, r)
	}
	if r, ok := rel(p.ConfigDir); ok {
		if e.Directory {
			return r == "." || r == "protection"
		}
		return r == "setup-state.json" || r == "runtime.json" || r == "generated-recovery.dpapi" || r == "restore-source.zip" || match(`\.setup-[0-9]+\.pending|protection/(?:signing\.dpapi|verification\.pem|current\.json)|protection/current\.json\.`+uninstallUUID+`\.tmp`, r)
	}
	if r, ok := rel(filepath.Dir(p.RecoveryFile)); ok {
		if e.Directory {
			return r == "."
		}
		return r == "clinic-recovery.pkg" || match(`\.setup-[0-9]+\.pending|clinic-recovery\.pkg\.`+uninstallUUID+`\.pending`, r)
	}
	return e.Directory && strings.EqualFold(path, filepath.Dir(p.ConfigDir))
}
