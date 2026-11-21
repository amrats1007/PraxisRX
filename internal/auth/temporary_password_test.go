package auth

import (
	"strings"
	"testing"
)

func TestTemporaryPasswordIsTwelveReadableCharacters(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		password := temporaryPassword()
		if len(password) != TemporaryPasswordLength || TemporaryPasswordLength != 12 {
			t.Fatalf("temporary password %q has %d characters, want 12", password, len(password))
		}
		for _, r := range password {
			if !strings.ContainsRune(temporaryPasswordAlphabet, r) {
				t.Fatalf("temporary password %q uses %q outside the readable alphabet", password, r)
			}
		}
		if _, err := HashPassword(password); err != nil {
			t.Fatalf("temporary password %q is rejected by the password policy: %v", password, err)
		}
		seen[password] = true
	}
	if len(seen) < 199 {
		t.Fatalf("temporary passwords repeat too often: %d unique of 200", len(seen))
	}
}
