//go:build windows

package clientsetup

import "testing"

func TestHostClientRemovalPreservesSharedCertificateAuthority(t *testing.T) {
	_, client := fixture(t, false)
	_, host := fixture(t, false)
	if err := validateHostClientRemovalRoots(host, client); err != nil {
		t.Fatalf("distinct host and client CAs rejected: %v", err)
	}
	for _, root := range [][]byte{client, []byte("invalid CA"), append(append([]byte(nil), host...), client...)} {
		if err := validateHostClientRemovalRoots(root, client); err == nil {
			t.Fatal("shared or ambiguous host authority can be removed by the client")
		}
	}
}
