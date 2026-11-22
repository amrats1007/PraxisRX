//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type journalOnlyReader struct {
	path string
	raw  []byte
}

func (r journalOnlyReader) ReadFile(_ context.Context, path string, _ int64) ([]byte, error) {
	if strings.EqualFold(path, r.path) {
		return r.raw, nil
	}
	return nil, os.ErrNotExist
}

func TestRemovalAndUpdateRefuseUnfinishedLANConversion(t *testing.T) {
	p := testPlan(t)
	target, err := LANConversionPlan(p, conversionRequest())
	if err != nil {
		t.Fatal(err)
	}
	j := journal{Version: 1, Plan: p, ReleaseSHA256: strings.Repeat("a", 64), RecoveryBinding: strings.Repeat("b", 64), Copied: true, TLS: true, Initialized: true, Installed: true, LANConversion: &lanConversion{Target: target}}
	raw, err := json.Marshal(j)
	if err != nil {
		t.Fatal(err)
	}
	loc := testLocations(p)
	reader := journalOnlyReader{path: filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json"), raw: raw}
	if _, _, _, err = authenticateUninstall(context.Background(), loc, reader); !errors.Is(err, ErrLANConversionPending) {
		t.Fatalf("removal accepted an unfinished switch: %v", err)
	}
	if _, _, _, err = authenticateRetainedControl(context.Background(), loc, reader, false, validatePermissionRepairPlanLocations, validateRepairPlanSchema); !errors.Is(err, ErrLANConversionPending) {
		t.Fatalf("update source accepted an unfinished switch: %v", err)
	}
}
