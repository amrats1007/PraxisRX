package core

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// raisedCodePattern matches domain errors created with E("code", status) or core.E(...).
var raisedCodePattern = regexp.MustCompile(`\bE\("([a-z0-9_]+)",\s*(\d+)\)`)

// Fail falls back to the generic invalid_input or conflict text for a code
// without its own message, which misleads users. Every code raised by server
// code must therefore have a specific bilingual message.
func TestEveryRaisedErrorCodeHasMessage(t *testing.T) {
	root := moduleRoot(t)
	raised := map[string][]string{}
	for _, dir := range []string{"internal", filepath.Join("cmd", "clinic-server")} {
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() {
				if d.Name() == "testdata" {
					return filepath.SkipDir
				}
				return nil
			}
			if !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			source, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			rel, _ := filepath.Rel(root, path)
			for _, line := range strings.Split(string(source), "\n") {
				for _, match := range raisedCodePattern.FindAllStringSubmatch(line, -1) {
					raised[match[1]] = append(raised[match[1]], filepath.ToSlash(rel))
				}
			}
			return nil
		})
		if err != nil {
			t.Fatalf("scan %s: %v", dir, err)
		}
	}
	// Guard against a scan that silently finds nothing after a layout change.
	if len(raised) < 100 {
		t.Fatalf("found only %d raised error codes; check the scanned directories", len(raised))
	}
	var missing []string
	for code, files := range raised {
		m, ok := messages[code]
		if !ok || strings.TrimSpace(m[0]) == "" || strings.TrimSpace(m[1]) == "" {
			missing = append(missing, code+" (raised in "+strings.Join(uniqueSorted(files), ", ")+")")
		}
	}
	sort.Strings(missing)
	if len(missing) > 0 {
		t.Fatalf("%d raised error codes have no Arabic and English message in internal/core/messages.go:\n%s", len(missing), strings.Join(missing, "\n"))
	}
}

func moduleRoot(t *testing.T) string {
	t.Helper()
	dir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			t.Fatal("go.mod not found above the test directory")
		}
		dir = parent
	}
}

func uniqueSorted(values []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, value := range values {
		if !seen[value] {
			seen[value] = true
			out = append(out, value)
		}
	}
	sort.Strings(out)
	return out
}
