package localstorage

import (
	"path/filepath"
	"testing"
)

func TestPrimaryStorageRejectsNetworkAndURLLocations(t *testing.T) {
	for _, path := range []string{`\\server\clinic\data`, `//server/clinic/data`, `\\?\UNC\server\share\data`, `smb://server/share`, `https://example.invalid/files`, `file:///C:/clinic`} {
		if err := Validate(path); err == nil {
			t.Errorf("accepted nonlocal storage %q", path)
		}
	}
	if err := Validate(filepath.Join(t.TempDir(), "data")); err != nil {
		t.Fatal(err)
	}
}
