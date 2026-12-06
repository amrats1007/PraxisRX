package main

import (
	"os"
	"path/filepath"
	"testing"
)

// withStdin supplies the recovery passphrase the way an operator pipes it.
func withStdin(t *testing.T, text string, run func() error) error {
	t.Helper()
	path := filepath.Join(t.TempDir(), "stdin")
	if err := os.WriteFile(path, []byte(text+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	previous := os.Stdin
	os.Stdin = f
	defer func() { os.Stdin = previous }()
	return run()
}

// The operator's drill end to end: initialize a clinic, export it, then drill
// the export on "another computer" (fresh directories, no clinic config).
func TestRestoreDrillCommandRestoresExportAndLeavesNoCopy(t *testing.T) {
	base := t.TempDir()
	data, backups := filepath.Join(base, "data"), filepath.Join(base, "backups")
	pkg, archive := filepath.Join(base, "clinic-recovery.pkg"), filepath.Join(base, "export.zip")
	const phrase = "operator held recovery passphrase"
	dev := []string{"--dev", "--data-dir", data, "--backup-dir", backups}
	if err := withStdin(t, phrase, func() error { return executeArgs(append([]string{"init", "--out", pkg}, dev...)) }); err != nil {
		t.Fatal(err)
	}
	if err := executeArgs(append([]string{"export", "--out", archive}, dev...)); err != nil {
		t.Fatal(err)
	}
	scratch := filepath.Join(base, "replacement-host", "drill")
	drill := []string{"restore-drill", "--dev", "--archive", archive, "--recovery", pkg, "--scratch", scratch}
	if err := withStdin(t, phrase, func() error { return executeArgs(drill) }); err != nil {
		t.Fatalf("drill failed: %v", err)
	}
	if _, err := os.Stat(scratch); !os.IsNotExist(err) {
		t.Fatalf("drill left a clinical copy: %v", err)
	}
	if err := withStdin(t, "wrong recovery passphrase here", func() error { return executeArgs(drill) }); err == nil {
		t.Fatal("drill with the wrong passphrase reported success")
	}
}

func TestRestoreDrillCommandRequiresItsInputs(t *testing.T) {
	scratch := filepath.Join(t.TempDir(), "drill")
	if err := executeArgs([]string{"restore-drill", "--dev", "--archive", "a.zip", "--scratch", scratch}); err == nil || safeOperationError(err) != err.Error() {
		t.Fatalf("missing recovery package: %v", err)
	}
	if _, err := os.Stat(scratch); !os.IsNotExist(err) {
		t.Fatal("rejected drill created its scratch directory")
	}
}
