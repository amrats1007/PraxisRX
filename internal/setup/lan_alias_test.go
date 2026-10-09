package setup

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLANAliasAddsOneOwnedEntryAndPreservesUnrelatedBytes(t *testing.T) {
	for _, original := range []string{"", "\xef\xbb\xbf", "# Windows hosts\r\n127.0.0.1 localhost\r\n", "# Unix lines\n::1 localhost\n", "# no final newline", "# CR lines\r::1 localhost\r", "127.0.0.1 other # PraxisRx mentioned only in a comment\r\n"} {
		got, created, err := addLANAlias([]byte(original))
		if err != nil || !created || !bytes.HasPrefix(got, []byte(original)) {
			t.Fatalf("unrelated content modified: %q %v", got, err)
		}
		if !strings.Contains(string(got), "127.0.0.1\tPraxisRx\t# PraxisRX managed LAN alias v1") {
			t.Fatalf("missing owned alias: %q", got)
		}
		again, created, err := addLANAlias(got)
		if err != nil || created || !bytes.Equal(got, again) {
			t.Fatalf("retry changed existing alias: %q %v", again, err)
		}
		removed, changed, err := removeLANAlias(got)
		if err != nil || !changed || !bytes.Equal(removed, []byte(original)) {
			t.Fatalf("rollback changed original content: want=%q got=%q %v", original, removed, err)
		}
	}
}

func TestLANAliasRefusesUnownedCaseInsensitiveIPv4AndIPv6Mappings(t *testing.T) {
	for _, original := range []string{"127.0.0.1 PraxisRx\r\n", "192.168.1.10\tother PRAXISRX # existing\n", "::1 praxisrx\n", "2001:db8::1 other praxisRx\n", "bad-address PraxisRx\n", "\xef\xbb\xbf127.0.0.1 praxisrx\n", "127.0.0.1\tPraxisRx\t# PraxisRX managed LAN alias v1 altered\n"} {
		got, created, err := addLANAlias([]byte(original))
		if err == nil || created || !bytes.Equal(got, []byte(original)) {
			t.Fatalf("unowned alias adopted or changed: %q %v", got, err)
		}
		got, changed, err := removeLANAlias([]byte(original))
		if err != nil || changed || !bytes.Equal(got, []byte(original)) {
			t.Fatalf("rollback removed unowned content: %q %v", got, err)
		}
	}
	owned, _, _ := addLANAlias([]byte("# original\n"))
	conflicting := append(append([]byte{}, owned...), []byte("192.168.1.10 PRAXISRX\n")...)
	if _, _, err := addLANAlias(conflicting); err == nil {
		t.Fatal("owned marker concealed a conflicting mapping")
	}
	removed, _, err := removeLANAlias(conflicting)
	if err != nil || string(removed) != "# original\n192.168.1.10 PRAXISRX\n" {
		t.Fatalf("rollback removed unrelated alias: %q %v", removed, err)
	}
}

func TestLANAliasAppliesOnlyToBrandedOriginsInBothModes(t *testing.T) {
	for _, tc := range []struct {
		lan    bool
		origin string
		want   bool
	}{{true, "https://PraxisRx:8443", true}, {true, "https://praxisrx:8443", true}, {false, "https://PraxisRx:8443", true}, {false, "https://localhost:8443", false}, {true, "https://CLINIC-PC:8443", false}, {false, "http://PraxisRx:8443", false}} {
		p := Plan{LAN: tc.lan, Runtime: Runtime{LANOrigin: tc.origin}}
		if lanAliasApplies(p) != tc.want {
			t.Fatalf("alias mode incorrect: %+v", tc)
		}
	}
}

func TestLANAliasRollbackKeepsLaterContentAndRefusesDuplicateOwnership(t *testing.T) {
	original := []byte("# original without final newline")
	owned, _, err := addLANAlias(original)
	if err != nil {
		t.Fatal(err)
	}
	later := append(append([]byte{}, owned...), []byte("10.0.0.5 later-host\r\n")...)
	removed, changed, err := removeLANAlias(later)
	if err != nil || !changed || string(removed) != "# original without final newline\r\n10.0.0.5 later-host\r\n" {
		t.Fatalf("later unrelated content damaged: %q %v", removed, err)
	}
	duplicate := append(append([]byte{}, owned...), []byte(ownedLANAlias+"\r\n")...)
	if _, _, err := addLANAlias(duplicate); err == nil {
		t.Fatal("duplicate owned alias adopted")
	}
	if got, changed, err := removeLANAlias(duplicate); err == nil || changed || !bytes.Equal(got, duplicate) {
		t.Fatal("ambiguous rollback removed owned entries")
	}
	for _, invalid := range [][]byte{[]byte("\xff\xfeh\x00"), []byte("# invalid\x00"), bytes.Repeat([]byte("#"), maxHostsBytes+1)} {
		if got, changed, err := addLANAlias(invalid); err == nil || changed || !bytes.Equal(got, invalid) {
			t.Fatal("unbounded or unsafe encoding modified")
		}
	}
}

type failingHostsFile struct {
	*os.File
	failWrite bool
	failSync  bool
}

func (f *failingHostsFile) Write(p []byte) (int, error) {
	if f.failWrite {
		f.failWrite = false
		n, _ := f.File.Write(p[:len(p)/2])
		return n, errors.New("simulated write failure")
	}
	return f.File.Write(p)
}
func (f *failingHostsFile) Sync() error {
	if f.failSync {
		f.failSync = false
		return errors.New("simulated flush failure")
	}
	return f.File.Sync()
}

func TestPinnedHostsPublicationRestoresOriginalOnWriteOrFlushFailure(t *testing.T) {
	for _, flush := range []bool{false, true} {
		path := filepath.Join(t.TempDir(), "hosts")
		original := []byte("\xef\xbb\xbf# retained\r\n127.0.0.1 localhost\r\n")
		if err := os.WriteFile(path, original, 0600); err != nil {
			t.Fatal(err)
		}
		f, err := os.OpenFile(path, os.O_RDWR, 0600)
		if err != nil {
			t.Fatal(err)
		}
		wrapped := &failingHostsFile{File: f, failWrite: !flush, failSync: flush}
		created, err := rewritePinnedHosts(context.Background(), wrapped, addLANAlias)
		if err == nil || created {
			t.Fatalf("failed publication reported success: %v", err)
		}
		f.Seek(0, io.SeekStart)
		actual, _ := io.ReadAll(f)
		f.Close()
		if !bytes.Equal(actual, original) {
			t.Fatalf("failed write changed hosts: %q", actual)
		}
	}
}
