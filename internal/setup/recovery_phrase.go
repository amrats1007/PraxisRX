package setup

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

type retainedRecoveryPhrase struct {
	Version int    `json:"version"`
	Binding string `json:"binding"`
	Phrase  string `json:"phrase"`
}

func recoveryPhraseBinding(j journal) string {
	if j.RecoveryBinding != "" {
		return j.RecoveryBinding
	}
	raw, _ := json.Marshal(struct {
		Plan    Plan
		Release string
	}{j.Plan, j.ReleaseSHA256})
	h := sha256.Sum256(raw)
	return hex.EncodeToString(h[:])
}

func generateRecoveryPhrase() (string, error) {
	var random [20]byte // 160 bits of entropy, independent of host/user identifiers.
	if _, err := rand.Read(random[:]); err != nil {
		return "", errors.New("automatic recovery phrase generation failed")
	}
	encoded := base32.NewEncoding("0123456789ABCDEFGHJKMNPQRSTVWXYZ").WithPadding(base32.NoPadding).EncodeToString(random[:])
	groups := make([]string, 0, 8)
	for i := 0; i < len(encoded); i += 4 {
		groups = append(groups, encoded[i:i+4])
	}
	return strings.Join(groups, "-"), nil
}

func checkedSetupRead(ctx context.Context, p Plan, fx Effects, path string, limit int64, check func(context.Context, Plan, string) error) ([]byte, error) {
	if err := fx.CheckJournalOwnership(ctx, p); err != nil {
		return nil, err
	}
	if err := check(ctx, p, path); err != nil {
		return nil, err
	}
	if err := RejectReparse(path); err != nil {
		return nil, err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("invalid retained recovery file")
	}
	raw, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || int64(len(raw)) > limit {
		return nil, errors.New("invalid retained recovery file")
	}
	return raw, nil
}

func readSetupRecoveryPackage(ctx context.Context, p Plan, fx Effects) ([]byte, error) {
	return checkedSetupRead(ctx, p, fx, filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg"), 4096, fx.CheckRecoveryPackagePath)
}

func verifyGeneratedRecoveryPackage(ctx context.Context, p Plan, fx Effects, phrase string, mustExist bool) error {
	pkg, err := readSetupRecoveryPackage(ctx, p, fx)
	if os.IsNotExist(err) && !mustExist {
		return nil
	}
	if err != nil {
		return err
	}
	return fx.ValidateRecoveryPhrase(ctx, p, pkg, phrase)
}

func selectSetupRecoveryPhrase(ctx context.Context, p Plan, j journal, supplied string, fx Effects) (active, generated string, err error) {
	path := filepath.Join(p.ConfigDir, "generated-recovery.dpapi")
	wrapped, readErr := checkedSetupRead(ctx, p, fx, path, 16384, fx.CheckPublicationPath)
	if readErr == nil {
		plain, e := fx.UnprotectRecoveryPhrase(ctx, p, wrapped)
		if e != nil {
			return "", "", errors.New("retained generated recovery phrase could not be opened")
		}
		defer func() {
			for i := range plain {
				plain[i] = 0
			}
		}()
		var retained retainedRecoveryPhrase
		binding := recoveryPhraseBinding(j)
		if len(plain) > 4096 || json.Unmarshal(plain, &retained) != nil || retained.Version != 1 || subtle.ConstantTimeCompare([]byte(retained.Binding), []byte(binding)) != 1 || ValidatePassphrase(retained.Phrase, retained.Phrase) != nil {
			return "", "", errors.New("retained generated recovery phrase does not match this installation")
		}
		if e = verifyGeneratedRecoveryPackage(ctx, p, fx, retained.Phrase, j.Initialized); e != nil {
			return "", "", errors.New("retained recovery package does not validate the generated phrase")
		}
		return retained.Phrase, retained.Phrase, nil
	}
	if !os.IsNotExist(readErr) {
		return "", "", readErr
	}
	_, packageErr := readSetupRecoveryPackage(ctx, p, fx)
	if packageErr == nil {
		return supplied, "", nil
	} // Legacy manual package: preserve its clinic-held secret.
	if !os.IsNotExist(packageErr) {
		return "", "", packageErr
	}
	if j.Initialized {
		return "", "", errors.New("initialized setup is missing its retained recovery package")
	}
	if supplied != "" {
		if e := ValidatePassphrase(supplied, supplied); e != nil {
			return "", "", e
		}
		return supplied, "", nil
	}
	phrase, e := generateRecoveryPhrase()
	if e != nil {
		return "", "", e
	}
	plain, e := json.Marshal(retainedRecoveryPhrase{1, recoveryPhraseBinding(j), phrase})
	if e != nil {
		return "", "", e
	}
	defer func() {
		for i := range plain {
			plain[i] = 0
		}
	}()
	wrapped, e = fx.ProtectRecoveryPhrase(ctx, p, plain)
	if e != nil {
		return "", "", errors.New("automatic recovery phrase protection failed")
	}
	if len(wrapped) == 0 || len(wrapped) > 16384 {
		return "", "", errors.New("invalid protected recovery phrase size")
	}
	if e = publishRecoveryPhrase(ctx, p, fx, path, wrapped); e != nil {
		return "", "", e
	}
	return phrase, phrase, nil
}

func publishRecoveryPhrase(ctx context.Context, p Plan, fx Effects, path string, wrapped []byte) error {
	check := func(target string) error {
		if err := fx.CheckJournalOwnership(context.WithoutCancel(ctx), p); err != nil {
			return err
		}
		return fx.CheckPublicationPath(context.WithoutCancel(ctx), p, target)
	}
	if err := check(path); err != nil {
		return err
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		return errors.New("generated recovery phrase stash already exists")
	}
	f, err := os.CreateTemp(p.ConfigDir, ".setup-*.pending")
	if err != nil {
		return err
	}
	stage := f.Name()
	defer os.Remove(stage)
	// Seal the empty staged leaf before writing any machine ciphertext. Even an
	// existing service with config read access cannot observe a readable secret
	// during a resumed attempt or inherit read access after final publication.
	if err = fx.ProtectRecoveryPhraseStage(ctx, p, stage); err != nil {
		f.Close()
		return err
	}
	if _, err = f.Write(wrapped); err != nil {
		f.Close()
		return err
	}
	if err = f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return publishStage(stage, path, false, check)
}
