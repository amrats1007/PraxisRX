package setup

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
)

// These methods extend the existing manual-setup fake without modifying its
// shared definition. The test cipher represents the external machine wrapper.
func (*testEffects) ProtectRecoveryPhrase(_ context.Context, _ Plan, plain []byte) ([]byte, error) {
	block, _ := aes.NewCipher(bytes.Repeat([]byte{7}, 32))
	g, _ := cipher.NewGCM(block)
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return g.Seal(nonce, nonce, plain, []byte("setup test fixture")), nil
}
func (*testEffects) UnprotectRecoveryPhrase(_ context.Context, _ Plan, wrapped []byte) ([]byte, error) {
	block, _ := aes.NewCipher(bytes.Repeat([]byte{7}, 32))
	g, _ := cipher.NewGCM(block)
	if len(wrapped) < g.NonceSize() {
		return nil, errors.New("invalid fixture envelope")
	}
	return g.Open(nil, wrapped[:g.NonceSize()], wrapped[g.NonceSize():], []byte("setup test fixture"))
}
func (*testEffects) CheckRecoveryPackagePath(_ context.Context, _ Plan, path string) error {
	return RejectReparse(path)
}
func (*testEffects) ProtectRecoveryPhraseStage(_ context.Context, _ Plan, path string) error {
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	if info.Size() != 0 {
		return errors.New("ciphertext was written before private stage authority")
	}
	return RejectReparse(path)
}
func (*testEffects) ValidateRecoveryPhrase(_ context.Context, _ Plan, pkg []byte, phrase string) error {
	return platform.ValidateRecoveryPassphrase(pkg, phrase)
}

type phraseEffects struct {
	*testEffects
	failAfterPackage  bool
	rejectStash       bool
	wraps             int
	leakFailureSecret bool
	raceStash         bool
}

func (f *phraseEffects) ProtectRecoveryPhrase(ctx context.Context, p Plan, plain []byte) ([]byte, error) {
	f.wraps++
	return f.testEffects.ProtectRecoveryPhrase(ctx, p, plain)
}
func (f *phraseEffects) CheckPublicationPath(ctx context.Context, p Plan, path string) error {
	if f.rejectStash && filepath.Base(path) == "generated-recovery.dpapi" {
		return errors.New("untrusted retained phrase authority")
	}
	return f.testEffects.CheckPublicationPath(ctx, p, path)
}

func (f *phraseEffects) ProtectRecoveryPhraseStage(ctx context.Context, p Plan, path string) error {
	if err := f.testEffects.ProtectRecoveryPhraseStage(ctx, p, path); err != nil {
		return err
	}
	if f.raceStash {
		return os.WriteFile(filepath.Join(p.ConfigDir, "generated-recovery.dpapi"), []byte("retained competing stash"), 0600)
	}
	return nil
}
func (f *phraseEffects) RunServer(ctx context.Context, p Plan, args []string, secret string) error {
	if args[0] == "tls" || args[0] == "tls-resume" {
		if _, err := platform.OpenVaultWithState(p.Runtime.DataDir, p.Runtime.StateDir, true, true); err != nil {
			return err
		}
	}
	if args[0] != "init" {
		return f.testEffects.RunServer(ctx, p, args, secret)
	}
	f.commands = append(f.commands, args[0])
	f.secrets = append(f.secrets, secret)
	if f.failCommand == "init" {
		if f.leakFailureSecret {
			return errors.New("synthetic failure includes " + secret)
		}
		return errors.New("synthetic initialization failure")
	}
	v, err := platform.OpenVaultWithState(p.Runtime.DataDir, p.Runtime.StateDir, true, false)
	if err != nil {
		return err
	}
	db, err := store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
	if err != nil {
		return err
	}
	defer db.Close()
	b, err := platform.NewBackup(core.New(db), v, p.Runtime.DataDir, p.Runtime.BackupDir)
	if err != nil {
		return err
	}
	pkg, err := b.InitializeRecovery(secret)
	if err != nil {
		return err
	}
	if err = os.WriteFile(p.RecoveryFile, pkg, 0600); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(p.Runtime.StateDir, "bootstrap.token"), []byte("private-setup-token"), 0600); err != nil {
		return err
	}
	if f.failAfterPackage {
		return errors.New("synthetic interrupted initialization")
	}
	return nil
}

func TestAutomaticRecoveryPhraseIsPrivateAndSurvivesCompletedResume(t *testing.T) {
	p, payload := testPlan(t), testPayload(t)
	f := &phraseEffects{testEffects: &testEffects{}}
	var progress []string
	result, err := Install(context.Background(), p, payload, "", f, func(s string) { progress = append(progress, s) })
	if err != nil {
		t.Fatal(err)
	}
	phrase := result.RecoveryPassphrase
	if len(phrase) < 32 || ValidatePassphrase(phrase, phrase) != nil {
		t.Fatal("automatic recovery phrase is not strong enough")
	}
	stash, err := os.ReadFile(filepath.Join(p.ConfigDir, "generated-recovery.dpapi"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(stash, []byte(phrase)) {
		t.Fatal("plaintext phrase retained on disk")
	}
	for _, path := range []string{p.ConfigFile, p.JournalFile} {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(raw, []byte(phrase)) {
			t.Fatal("phrase serialized into runtime or journal")
		}
	}
	raw, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte(phrase)) || strings.Contains(strings.Join(progress, " "), phrase) {
		t.Fatal("phrase leaked into result JSON or progress")
	}
	for i, secret := range f.secrets {
		if (f.commands[i] == "init") != (secret == phrase) {
			t.Fatal("phrase passed to a non-initialization command")
		}
	}
	resumed, err := Install(context.Background(), p, payload, "", f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if resumed.RecoveryPassphrase != phrase || f.wraps != 1 {
		t.Fatal("completed resume replaced retained phrase")
	}
}

func TestAutomaticRecoveryPhrasePersistsAcrossFailedInitialization(t *testing.T) {
	for _, afterPackage := range []bool{false, true} {
		t.Run(map[bool]string{false: "before package", true: "after package"}[afterPackage], func(t *testing.T) {
			p, payload := testPlan(t), testPayload(t)
			f := &phraseEffects{testEffects: &testEffects{}, failAfterPackage: afterPackage}
			if !afterPackage {
				f.failCommand = "init"
			}
			first, err := Install(context.Background(), p, payload, "", f, nil)
			if err == nil || first.RecoveryPassphrase == "" {
				t.Fatal("failed owned setup did not retain its generated phrase")
			}
			if strings.Contains(err.Error(), first.RecoveryPassphrase) {
				t.Fatal("phrase leaked into failure")
			}
			f.failCommand = ""
			f.failAfterPackage = false
			second, err := Install(context.Background(), p, payload, "", f, nil)
			if err != nil {
				t.Fatal(err)
			}
			if second.RecoveryPassphrase != first.RecoveryPassphrase || f.wraps != 1 {
				t.Fatal("retry generated another recovery phrase")
			}
		})
	}
}

func TestRetainedGeneratedPhraseMustMatchPackageBeforeExposure(t *testing.T) {
	p, payload := testPlan(t), testPayload(t)
	f := &phraseEffects{testEffects: &testEffects{}, failAfterPackage: true}
	first, err := Install(context.Background(), p, payload, "", f, nil)
	if err == nil {
		t.Fatal("fixture did not fail after package")
	}
	if err = os.WriteFile(filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg"), []byte("unrelated corrupt package"), 0600); err != nil {
		t.Fatal(err)
	}
	f.failAfterPackage = false
	result, err := Install(context.Background(), p, payload, "", f, nil)
	if err == nil || result.RecoveryPassphrase != "" {
		t.Fatal("unvalidated phrase exposed for a different package")
	}
	if strings.Contains(err.Error(), first.RecoveryPassphrase) {
		t.Fatal("retained phrase leaked into package error")
	}
}

func TestExistingManualRecoveryDoesNotInventOrRetainPhrase(t *testing.T) {
	p, payload := testPlan(t), testPayload(t)
	f := &testEffects{}
	manual := "clinic held legacy manual phrase"
	first, err := Install(context.Background(), p, payload, manual, f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if first.RecoveryPassphrase != "" {
		t.Fatal("manual phrase exposed as generated")
	}
	result, err := Install(context.Background(), p, payload, "", f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.RecoveryPassphrase != "" {
		t.Fatal("old package replaced with invented phrase")
	}
	if _, err = os.Stat(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); !os.IsNotExist(err) {
		t.Fatal("manual phrase was stashed")
	}
}

func TestGeneratedPhraseRejectsUntrustedRetainedAuthority(t *testing.T) {
	p, payload := testPlan(t), testPayload(t)
	f := &phraseEffects{testEffects: &testEffects{failCommand: "init"}}
	if _, err := Install(context.Background(), p, payload, "", f, nil); err == nil {
		t.Fatal("fixture did not fail")
	}
	f.failCommand = ""
	f.rejectStash = true
	result, err := Install(context.Background(), p, payload, "", f, nil)
	if err == nil || result.RecoveryPassphrase != "" {
		t.Fatal("untrusted precreated stash adopted")
	}
}

func TestGeneratedPhraseRejectsChangedPlanReleaseBinding(t *testing.T) {
	p, payload := testPlan(t), testPayload(t)
	f := &phraseEffects{testEffects: &testEffects{failCommand: "init"}}
	first, err := Install(context.Background(), p, payload, "", f, nil)
	if err == nil {
		t.Fatal("fixture did not fail")
	}
	path := filepath.Join(p.ConfigDir, "generated-recovery.dpapi")
	wrapped, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := f.UnprotectRecoveryPhrase(context.Background(), p, wrapped)
	if err != nil {
		t.Fatal(err)
	}
	var retained retainedRecoveryPhrase
	if err = json.Unmarshal(plain, &retained); err != nil {
		t.Fatal(err)
	}
	retained.Binding = strings.Repeat("0", 64)
	plain, _ = json.Marshal(retained)
	wrapped, err = f.testEffects.ProtectRecoveryPhrase(context.Background(), p, plain)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, wrapped, 0600); err != nil {
		t.Fatal(err)
	}
	f.failCommand = ""
	result, err := Install(context.Background(), p, payload, "", f, nil)
	if err == nil || result.RecoveryPassphrase != "" {
		t.Fatal("different immutable installation binding accepted")
	}
	if strings.Contains(err.Error(), first.RecoveryPassphrase) {
		t.Fatal("rejected phrase leaked")
	}
}

func TestPrecreatedPhraseWithoutOwnedJournalIsNeverAdopted(t *testing.T) {
	p := testPlan(t)
	if err := os.MkdirAll(p.ConfigDir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(p.ConfigDir, "generated-recovery.dpapi"), []byte("precreated"), 0600); err != nil {
		t.Fatal(err)
	}
	f := &phraseEffects{testEffects: &testEffects{}}
	result, err := Install(context.Background(), p, testPayload(t), "", f, nil)
	if err == nil || result.RecoveryPassphrase != "" || f.prepared || f.wraps != 0 {
		t.Fatal("unowned phrase namespace was adopted or normalized")
	}
}

func TestGeneratedPhraseErrorsRemainPrivateOnPartialFailure(t *testing.T) {
	p := testPlan(t)
	f := &phraseEffects{testEffects: &testEffects{failCommand: "init"}, leakFailureSecret: true}
	result, err := Install(context.Background(), p, testPayload(t), "", f, nil)
	if err == nil || result.RecoveryPassphrase == "" {
		t.Fatal("fixture did not return owned partial recovery material")
	}
	if strings.Contains(err.Error(), result.RecoveryPassphrase) {
		t.Fatal("phrase echoed into failure message")
	}
	raw, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte(result.RecoveryPassphrase)) {
		t.Fatal("partial result serialized private phrase")
	}
}

func TestGeneratedPhraseAtomicPublicationNeverOverwritesCompetingStash(t *testing.T) {
	p := testPlan(t)
	f := &phraseEffects{testEffects: &testEffects{}, raceStash: true}
	result, err := Install(context.Background(), p, testPayload(t), "", f, nil)
	if err == nil || result.RecoveryPassphrase != "" {
		t.Fatal("competing stash overwritten or new phrase exposed")
	}
	if raw, err := os.ReadFile(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); err != nil || string(raw) != "retained competing stash" {
		t.Fatalf("competing stash changed: %v", err)
	}
	if len(f.commands) != 0 {
		t.Fatal("initialization continued after phrase publication failed")
	}
}
