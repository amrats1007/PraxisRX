//go:build windows

package setup

import (
	"encoding/json"
	"testing"
)

func TestHostNetworkRemovalEvidenceBoundToSelectedAdapterAndOriginalState(t *testing.T) {
	p := testPlan(t)
	p.LAN = true
	p.Runtime.Listen = ":8443"
	p.Network = hostNetworkFixture()
	e := hostNetworkRemovalEvidence{Request: *p.Network, Before: hostNetworkBefore()}
	raw, _ := json.Marshal(e)
	if _, err := decodeHostNetworkRemovalEvidence(p, string(raw)); err != nil {
		t.Fatal(err)
	}
	e.Request.IPv4 = "192.168.10.51"
	raw, _ = json.Marshal(e)
	if _, err := decodeHostNetworkRemovalEvidence(p, string(raw)); err == nil {
		t.Fatal("changed request accepted")
	}
	if _, err := decodeHostNetworkRemovalEvidence(p, `{"Request":{},"Request":{},"Before":{}}`); err == nil {
		t.Fatal("ambiguous network evidence accepted")
	}
}
