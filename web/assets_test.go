package web

import (
	"bytes"
	"io/fs"
	"regexp"
	"testing"
)

func TestBuiltStartupScriptMatchesPolicyAsset(t *testing.T) {
	files, err := Files()
	if err != nil {
		t.Fatal(err)
	}
	index, err := fs.ReadFile(files, "index.html")
	if err != nil {
		t.Fatal(err)
	}
	script, err := fs.ReadFile(files, "startup.js")
	if err != nil {
		t.Fatal(err)
	}
	script = bytes.ReplaceAll(bytes.ReplaceAll(script, []byte("\r\n"), []byte("\n")), []byte("\r"), []byte("\n"))
	inline := regexp.MustCompile(`(?s)<script data-startup-bootstrap>(.*?)</script>`).FindSubmatch(index)
	if len(inline) != 2 || !bytes.Equal(inline[1], script) {
		t.Fatal("built inline bootstrap must exactly match the bundled asset authorizing its CSP hash")
	}
}
