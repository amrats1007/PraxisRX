package main

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
	"os"
	"path/filepath"
	"testing"
)

func TestReleaseInfoDoesNotOpenClinicConfiguration(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "must-not-exist")
	saved := os.Stdout
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdout = w
	err = executeArgs([]string{"release-info", "--config", path})
	w.Close()
	os.Stdout = saved
	defer r.Close()
	if err != nil {
		t.Fatal(err)
	}
	var d platform.ReleaseDescriptor
	if err = json.NewDecoder(r).Decode(&d); err != nil {
		t.Fatal(err)
	}
	if d.Version != "PraxisRX 1.0.0" || d.SchemaVersion != store.SchemaVersion || d.MinSchemaVersion != 1 || d.MaxSchemaVersion != store.SchemaVersion || d.UpdateProtocol != 1 {
		t.Fatalf("%+v", d)
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("metadata opened clinic state")
	}
}
