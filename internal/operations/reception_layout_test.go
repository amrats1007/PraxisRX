package operations

import (
	"strings"
	"testing"
)

func TestReceptionListArrangementPersistsWithVersionAndReplay(t *testing.T) {
	h := setup(t)
	stacked := strings.Replace(preferenceBody, `"layout":"split"`, `"layout":"stacked"`, 1)
	for _, key := range []string{"stacked-arrangement", "stacked-arrangement"} {
		code, out := h.call("staff", "PUT", "reception/preferences", stacked, key)
		if code != 200 {
			t.Fatal(code, out)
		}
		prefs := out["data"].(map[string]any)
		if prefs["layout"] != "stacked" || prefs["version"] != float64(1) {
			t.Fatal("arrangement replay changed preference version", prefs)
		}
	}
	code, out := h.call("staff", "GET", "reception/preferences", "", "")
	if code != 200 || out["data"].(map[string]any)["layout"] != "stacked" {
		t.Fatal("vertical arrangement not restored", code, out)
	}
	code, out = h.call("staff", "PUT", "reception/preferences", preferenceBody, "stale-arrangement")
	if code != 409 {
		t.Fatal("stale arrangement overwrote current preferences", code, out)
	}
	horizontal := strings.Replace(preferenceBody, `"version":0`, `"version":1`, 1)
	code, out = h.call("staff", "PUT", "reception/preferences", horizontal, "horizontal-arrangement")
	if code != 200 || out["data"].(map[string]any)["version"] != float64(2) || out["data"].(map[string]any)["layout"] != "split" {
		t.Fatal("horizontal arrangement not saved", code, out)
	}
}
