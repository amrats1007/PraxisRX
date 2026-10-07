package platform

import (
	"bytes"
	"errors"
)

const setupRecoveryPrefix = "PRXSETUP1"

// The caller must prove the private installer authority before persisting or
// reading this machine-bound ciphertext. The payload includes its plan binding.
func ProtectSetupRecoveryPhrase(plain []byte) ([]byte, error) {
	if len(plain) == 0 || len(plain) > 4096 {
		return nil, errors.New("invalid setup recovery payload")
	}
	wrapped, err := protectMachine(plain)
	if err != nil {
		return nil, errors.New("setup recovery phrase machine protection failed")
	}
	return append([]byte(setupRecoveryPrefix), wrapped...), nil
}

func UnprotectSetupRecoveryPhrase(wrapped []byte) ([]byte, error) {
	if len(wrapped) > 16384 || !bytes.HasPrefix(wrapped, []byte(setupRecoveryPrefix)) {
		return nil, errors.New("invalid retained setup recovery payload")
	}
	plain, err := unprotectMachine(wrapped[len(setupRecoveryPrefix):])
	if err != nil || len(plain) == 0 || len(plain) > 4096 {
		return nil, errors.New("retained setup recovery phrase machine protection failed")
	}
	return plain, nil
}

// ValidateRecoveryPassphrase proves the retained generated phrase opens the
// actual portable recovery envelope without exposing its backup key.
func ValidateRecoveryPassphrase(pkg []byte, phrase string) error {
	key, err := unlockRecovery(pkg, phrase)
	if err != nil {
		return ErrIntegrity
	}
	for i := range key {
		key[i] = 0
	}
	return nil
}
