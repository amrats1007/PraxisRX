package clientsetup

import (
	"bytes"
	"testing"
)

func TestHostsPreservesUnrelatedBytes(t *testing.T) {
	raw := []byte("# custom\r\n127.0.0.1 localhost\n")
	line := []byte("192.168.9.2\tPraxisRX\t# PraxisRX client v1 test")
	added, e := TransformHosts(raw, line, false)
	if e != nil {
		t.Fatal(e)
	}
	removed, e := TransformHosts(added, line, true)
	if e != nil || !bytes.Equal(raw, removed) {
		t.Fatalf("%q %v", removed, e)
	}
	if _, e = TransformHosts([]byte("192.168.9.3 PraxisRX\n"), line, false); e == nil {
		t.Fatal("conflict accepted")
	}
}
