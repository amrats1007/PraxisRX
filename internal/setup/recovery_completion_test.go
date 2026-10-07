package setup

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

type lateRecoveryFailureEffects struct {
	*phraseEffects
	alias bool
}

func (f *lateRecoveryFailureEffects) EnsureLANAlias(context.Context, Plan) (bool, error) {
	f.alias = true
	return true, nil
}
func (f *lateRecoveryFailureEffects) RemoveLANAlias(context.Context, Plan) error {
	f.alias = false
	return nil
}
func (f *lateRecoveryFailureEffects) WaitReady(ctx context.Context, p Plan) error {
	if err := f.testEffects.WaitReady(ctx, p); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg"), []byte("corrupted after initial recovery setup"), 0600)
}

func TestLateRecoveryValidationFailureRollsBackBeforeCompletedJournal(t *testing.T) {
	p := lanInstallPlan(t)
	f := &lateRecoveryFailureEffects{phraseEffects: &phraseEffects{testEffects: &testEffects{}}}
	result, err := Install(context.Background(), p, testPayload(t), "", f, nil)
	if err == nil || result.RecoveryPassphrase != "" {
		t.Fatal("late package failure was reported as validated recovery")
	}
	if f.service.Exists || f.trusted || f.firewall || f.alias {
		t.Fatal("late validation failure left newly-created installation effects active")
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	if j.Complete || j.Installed {
		t.Fatal("late validation failure left a completed installer journal")
	}
	shortcut := filepath.Join(filepath.Dir(p.AppDir), "shortcuts", "PraxisRX.url")
	if _, err = os.Stat(shortcut); !os.IsNotExist(err) {
		t.Fatal("late validation failure left its newly-created shortcut")
	}
	if _, err = os.Stat(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); err != nil {
		t.Fatal("failure removed protected recovery custody")
	}
}
