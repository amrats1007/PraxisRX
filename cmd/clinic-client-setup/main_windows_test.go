//go:build windows

package main

import "testing"

func TestCLIParsesStaticAndRemovalWithoutLosingValues(t *testing.T) {
	o, e := parse([]string{"--kit", `C:\public kit`, "--manual-network", "--adapter", "adapter-id", "--ipv4", "192.168.4.3", "--prefix", "24", "--gateway", "", "--dns", "", "--uninstall"})
	if e != nil || !o.remove || !o.manual || o.kit != `C:\public kit` || o.ip != "192.168.4.3" {
		t.Fatalf("%+v %v", o, e)
	}
}
func TestCLIRejectsUnknownArgument(t *testing.T) {
	if _, e := parse([]string{"--erase-browser"}); e == nil {
		t.Fatal("unknown option accepted")
	}
}
func TestStagedRemovalArguments(t *testing.T) {
	o, e := parse([]string{"--uninstall-staged", "--parent-pid", "123"})
	if e != nil || !o.staged || o.parentPID != 123 {
		t.Fatalf("%+v %v", o, e)
	}
}
func TestParentWaitRejectsInvalidPIDWithoutProcessAccess(t *testing.T) {
	if waitParent(0, "") == nil {
		t.Fatal("invalid PID accepted")
	}
}
