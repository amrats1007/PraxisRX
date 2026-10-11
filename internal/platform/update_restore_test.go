package platform

import (
	"archive/zip"
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

type localUpdateFixture struct {
	base, data, state, archive, blob string
	protected                        map[string][]byte
}

func makeLocalUpdateFixture(t *testing.T, development, legacy bool) localUpdateFixture {
	t.Helper()
	ctx := context.Background()
	f := localUpdateFixture{base: t.TempDir(), protected: map[string][]byte{}}
	f.data = filepath.Join(f.base, "data")
	state := filepath.Join(f.base, "state")
	if legacy {
		state = ""
	}
	v, err := OpenVaultWithState(f.data, state, development, true)
	if err != nil {
		t.Fatal(err)
	}
	f.state = v.StateDir()
	if _, err = ProvisionTLS(v, "https://clinic.lan:8443", nil); err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(f.data, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("INSERT INTO patients(id,name,created_at) VALUES('checkpoint-patient','Original clinical record',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	f.blob, err = v.Put([]byte("checkpoint attachment bytes"))
	if err != nil {
		t.Fatal(err)
	}
	b, err := NewBackup(core.New(db), v, f.data, filepath.Join(f.base, "backups"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.InitializeRecovery("manual phrase retained only by clinic administrator"); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if err = b.Export(ctx, &archive); err != nil {
		t.Fatal(err)
	}
	f.archive = filepath.Join(f.base, "checkpoint.zip")
	if err = os.WriteFile(f.archive, archive.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	for _, sub := range []string{"keys", "tls"} {
		err = filepath.WalkDir(filepath.Join(f.state, sub), func(path string, d os.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if d.IsDir() {
				return nil
			}
			raw, e := os.ReadFile(path)
			if e == nil {
				f.protected[path] = raw
			}
			return e
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func (f localUpdateFixture) assertOriginalRetained(t *testing.T) {
	t.Helper()
	for path, want := range f.protected {
		raw, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(raw, want) {
			t.Fatalf("original authority changed at %s: %v", path, err)
		}
	}
	entries, err := os.ReadDir(f.state)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".praxisrx-update-") {
			t.Fatalf("verification plaintext staging retained: %s", entry.Name())
		}
	}
}

// Missing data restoration or key rewrapping breaks these assertions.
func TestLocalUpdateArchiveRestoresDataWithoutPhraseOrChangingOriginalAuthority(t *testing.T) {
	for _, legacy := range []bool{false, true} {
		t.Run(map[bool]string{false: "separate state", true: "legacy state"}[legacy], func(t *testing.T) {
			f := makeLocalUpdateFixture(t, true, legacy)
			if err := VerifyLocalUpdateArchive(context.Background(), f.archive, f.state, true); err != nil {
				t.Fatal(err)
			}
			f.assertOriginalRetained(t)
			dest := filepath.Join(f.base, "restored")
			if err := os.Mkdir(dest, 0700); err != nil {
				t.Fatal(err)
			}
			if err := RestoreLocalUpdateArchive(context.Background(), f.archive, dest, f.state, true); err != nil {
				t.Fatal(err)
			}
			f.assertOriginalRetained(t)
			for _, name := range []string{"keys", "tls", "snapshot.zip"} {
				if _, err := os.Lstat(filepath.Join(dest, name)); !os.IsNotExist(err) {
					t.Fatalf("data-only restore published %s: %v", name, err)
				}
			}
			db, err := sql.Open("sqlite", filepath.Join(dest, "clinic.db")+"?mode=ro")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var name string
			if err = db.QueryRow("SELECT name FROM patients WHERE id='checkpoint-patient'").Scan(&name); err != nil || name != "Original clinical record" {
				t.Fatalf("original record missing: %q %v", name, err)
			}
			wrapped, err := os.ReadFile(filepath.Join(f.state, "keys", "runtime.key"))
			if err != nil {
				t.Fatal(err)
			}
			key, err := unwrapKey(wrapped, true)
			if err != nil {
				t.Fatal(err)
			}
			restored := &Vault{dir: dest, stateDir: f.state, key: key, development: true}
			blob, err := restored.Get(f.blob)
			if err != nil || string(blob) != "checkpoint attachment bytes" {
				t.Fatalf("original encrypted attachment missing: %q %v", blob, err)
			}
			originals, err := os.ReadDir(filepath.Join(f.data, "blobs"))
			if err != nil {
				t.Fatal(err)
			}
			for _, object := range originals {
				want, _ := os.ReadFile(filepath.Join(f.data, "blobs", object.Name()))
				got, err := os.ReadFile(filepath.Join(dest, "blobs", object.Name()))
				if err != nil || !bytes.Equal(got, want) {
					t.Fatalf("encrypted object changed: %s %v", object.Name(), err)
				}
			}
		})
	}
}

// Accepting backup-key-only custody misses a replaced runtime key.
func TestLocalUpdateArchiveRejectsWrongOriginalStateAndRuntimeKey(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	wrong := makeLocalUpdateFixture(t, true, false)
	for _, operation := range []string{"verify", "restore"} {
		var err error
		if operation == "verify" {
			err = VerifyLocalUpdateArchive(context.Background(), f.archive, wrong.state, true)
		} else {
			err = RestoreLocalUpdateArchive(context.Background(), f.archive, filepath.Join(f.base, "wrong-restored"), wrong.state, true)
		}
		if err == nil {
			t.Fatalf("%s accepted another clinic's original state", operation)
		}
	}
	path := filepath.Join(f.state, "keys", "runtime.key")
	original := f.protected[path]
	replaced := append([]byte(nil), original...)
	replaced[len(replaced)-1] ^= 1
	if err := os.WriteFile(path, replaced, 0600); err != nil {
		t.Fatal(err)
	}
	if err := VerifyLocalUpdateArchive(context.Background(), f.archive, f.state, true); err == nil {
		t.Fatal("archived runtime key mismatch accepted")
	}
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	f.assertOriginalRetained(t)
	wrong.assertOriginalRetained(t)
}

func rewriteLocalUpdateArchive(t *testing.T, source, dest, mutation string) {
	t.Helper()
	reader, err := zip.OpenReader(source)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	var raw bytes.Buffer
	writer := zip.NewWriter(&raw)
	changed := false
	for _, part := range reader.File {
		object := strings.HasPrefix(part.Name, "objects/")
		if mutation == "missing object" && object && !changed {
			changed = true
			continue
		}
		in, err := part.Open()
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(in)
		in.Close()
		if err != nil {
			t.Fatal(err)
		}
		if !changed && ((mutation == "tampered object" && object) || (mutation == "tampered snapshot" && strings.HasPrefix(part.Name, "snapshot-")) || (mutation == "tampered package" && part.Name == "recovery.pkg")) {
			b[len(b)-1] ^= 1
			changed = true
		}
		out, err := writer.Create(part.Name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = out.Write(b); err != nil {
			t.Fatal(err)
		}
	}
	if !changed {
		t.Fatalf("mutation %q did not change fixture", mutation)
	}
	if err = writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(dest, raw.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
}

// Omitted object/package authentication would publish incomplete or alien data.
func TestLocalUpdateArchiveRejectsTamperAndMissingObjectsWithoutPublishing(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	for _, mutation := range []string{"tampered object", "missing object", "tampered snapshot", "tampered package"} {
		t.Run(mutation, func(t *testing.T) {
			archive := filepath.Join(f.base, strings.ReplaceAll(mutation, " ", "-")+".zip")
			rewriteLocalUpdateArchive(t, f.archive, archive, mutation)
			if err := VerifyLocalUpdateArchive(context.Background(), archive, f.state, true); err == nil {
				t.Fatal("invalid checkpoint verified")
			}
			dest := filepath.Join(f.base, strings.ReplaceAll(mutation, " ", "-")+"-restored")
			if err := os.Mkdir(dest, 0700); err != nil {
				t.Fatal(err)
			}
			before, _ := os.Stat(dest)
			if err := RestoreLocalUpdateArchive(context.Background(), archive, dest, f.state, true); err == nil {
				t.Fatal("invalid checkpoint restored")
			}
			after, err := os.Stat(dest)
			if err != nil || !os.SameFile(before, after) {
				t.Fatal("original empty destination identity changed")
			}
			entries, err := os.ReadDir(dest)
			if err != nil || len(entries) != 0 {
				t.Fatalf("invalid checkpoint published files: %v", err)
			}
			f.assertOriginalRetained(t)
		})
	}
}

func TestLocalUpdateArchivePreservesPopulatedDestinationAndCancellation(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	dest := filepath.Join(f.base, "existing")
	if err := os.Mkdir(dest, 0700); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(dest, "retained-record")
	if err := os.WriteFile(marker, []byte("new records must survive"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := RestoreLocalUpdateArchive(context.Background(), f.archive, dest, f.state, true); err == nil {
		t.Fatal("populated destination replaced")
	}
	got, err := os.ReadFile(marker)
	if err != nil || string(got) != "new records must survive" {
		t.Fatal("existing record changed")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := VerifyLocalUpdateArchive(ctx, f.archive, f.state, true); !errors.Is(err, context.Canceled) {
		t.Fatalf("verification cancellation: %v", err)
	}
	dest = filepath.Join(f.base, "canceled")
	if err := os.Mkdir(dest, 0700); err != nil {
		t.Fatal(err)
	}
	before, _ := os.Stat(dest)
	if err := RestoreLocalUpdateArchive(ctx, f.archive, dest, f.state, true); !errors.Is(err, context.Canceled) {
		t.Fatalf("restore cancellation: %v", err)
	}
	after, _ := os.Stat(dest)
	if !os.SameFile(before, after) {
		t.Fatal("cancellation replaced destination")
	}
	f.assertOriginalRetained(t)
}

func TestLocalUpdateArchiveDoesNotInferDevelopmentWrapper(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	if err := VerifyLocalUpdateArchive(context.Background(), f.archive, f.state, false); err == nil {
		t.Fatal("production inferred development key wrapping")
	}
	if err := RestoreLocalUpdateArchive(context.Background(), f.archive, filepath.Join(f.base, "production"), f.state, false); err == nil {
		t.Fatal("production restore inferred development key wrapping")
	}
	f.assertOriginalRetained(t)
}

func TestLocalUpdateArchiveRejectsRedirects(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	link := filepath.Join(f.base, "redirect")
	if err := os.Symlink(f.state, link); err != nil {
		t.Skipf("symlink creation unavailable: %v", err)
	}
	if err := VerifyLocalUpdateArchive(context.Background(), f.archive, link, true); err == nil {
		t.Fatal("redirected original state accepted")
	}
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(f.archive, link); err != nil {
		t.Fatal(err)
	}
	if err := VerifyLocalUpdateArchive(context.Background(), link, f.state, true); err == nil {
		t.Fatal("redirected archive accepted")
	}
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	empty := filepath.Join(f.base, "empty")
	if err := os.Mkdir(empty, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(empty, link); err != nil {
		t.Fatal(err)
	}
	if err := RestoreLocalUpdateArchive(context.Background(), f.archive, link, f.state, true); err == nil {
		t.Fatal("redirected destination accepted")
	}
	f.assertOriginalRetained(t)
}

// Cleanup must never derive deletion authority from a matching pathname alone.
func TestLocalUpdateStageCleanupRetainsReplacedAndUnknownObjects(t *testing.T) {
	for _, replacement := range []bool{false, true} {
		t.Run(map[bool]string{false: "unknown child", true: "replaced root"}[replacement], func(t *testing.T) {
			parent := t.TempDir()
			stage, err := newLocalUpdateStage(parent, true, true)
			if err != nil {
				t.Fatal(err)
			}
			if replacement {
				if err = os.Rename(stage.path, stage.path+"-original"); err != nil {
					t.Fatal(err)
				}
				if err = os.Mkdir(stage.path, 0700); err != nil {
					t.Fatal(err)
				}
			}
			marker := filepath.Join(stage.path, "unowned")
			if err = os.WriteFile(marker, []byte("retain foreign object"), 0600); err != nil {
				t.Fatal(err)
			}
			if err = stage.cleanup(); err == nil {
				t.Fatal("changed staging namespace accepted for deletion")
			}
			got, err := os.ReadFile(marker)
			if err != nil || string(got) != "retain foreign object" {
				t.Fatal("cleanup deleted foreign object")
			}
		})
	}
}

func TestLocalUpdateArchiveRejectsDamagedOriginalRecoveryAuthority(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	for _, name := range []string{"backup.key", "recovery.pkg", "recovery.tag"} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(f.state, "keys", name)
			want := f.protected[path]
			raw := append([]byte(nil), want...)
			raw[len(raw)-1] ^= 1
			if err := os.WriteFile(path, raw, 0600); err != nil {
				t.Fatal(err)
			}
			if err := VerifyLocalUpdateArchive(context.Background(), f.archive, f.state, true); err == nil {
				t.Fatal("damaged original recovery authority accepted")
			}
			if err := os.WriteFile(path, want, 0600); err != nil {
				t.Fatal(err)
			}
			f.assertOriginalRetained(t)
		})
	}
}

// Cancellation at the first plaintext write must clean only the owned stage and
// retain the caller's empty destination; it also proves staging stays in state.
type cancelWhenLocalCheckpointStaged struct {
	context.Context
	state  string
	cancel context.CancelFunc
}

func (c cancelWhenLocalCheckpointStaged) Err() error {
	entries, _ := os.ReadDir(c.state)
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".praxisrx-update-") {
			if _, err := os.Stat(filepath.Join(c.state, entry.Name(), "snapshot.zip")); err == nil {
				c.cancel()
			}
		}
	}
	return c.Context.Err()
}
func TestLocalUpdateArchiveCancellationDuringPlaintextStagingRetainsDestination(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	for _, restore := range []bool{false, true} {
		ctx, cancel := context.WithCancel(context.Background())
		controlled := cancelWhenLocalCheckpointStaged{Context: ctx, state: f.state, cancel: cancel}
		dest := filepath.Join(f.base, "cancel-in-flight")
		var err error
		if restore {
			if err = os.Mkdir(dest, 0700); err != nil {
				t.Fatal(err)
			}
			before, _ := os.Stat(dest)
			err = RestoreLocalUpdateArchive(controlled, f.archive, dest, f.state, true)
			after, _ := os.Stat(dest)
			if !os.SameFile(before, after) {
				t.Fatal("in-flight cancellation changed destination identity")
			}
			entries, _ := os.ReadDir(dest)
			if len(entries) != 0 {
				t.Fatal("in-flight cancellation published data")
			}
		} else {
			err = VerifyLocalUpdateArchive(controlled, f.archive, f.state, true)
		}
		cancel()
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("in-flight cancellation was not preserved: %v", err)
		}
		f.assertOriginalRetained(t)
	}
}

func TestLocalUpdateStageCleanupRetainsEmptyReplacementIdentity(t *testing.T) {
	stage, err := newLocalUpdateStage(t.TempDir(), true, true)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(stage.path, stage.path+"-original"); err != nil {
		t.Fatal(err)
	}
	if err = os.Mkdir(stage.path, 0700); err != nil {
		t.Fatal(err)
	}
	if err = stage.cleanup(); err == nil {
		t.Fatal("cleanup accepted an empty replacement identity")
	}
	if _, err = os.Stat(stage.path); err != nil {
		t.Fatalf("empty replacement deleted: %v", err)
	}
}

func TestLocalUpdatePublisherFailureRetainsOwnedStageWithoutPublishingDestination(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	dest := filepath.Join(f.base, "publisher-destination")
	if err := os.Mkdir(dest, 0700); err != nil {
		t.Fatal(err)
	}
	before, _ := os.Stat(dest)
	callbackError := errors.New("publisher durable receipt interrupted")
	var stage string
	err := RestoreLocalUpdateArchiveWithPublisher(context.Background(), f.archive, dest, f.state, true, func(proof LocalUpdatePublication) error {
		path := proof.Path()
		stage = path
		if _, err := os.Stat(filepath.Join(path, "clinic.db")); err != nil {
			t.Fatal("publisher received no validated database")
		}
		if _, err := os.Stat(filepath.Join(path, "blobs", f.blob+".blob")); err != nil {
			t.Fatal("publisher received no validated attachment")
		}
		return callbackError
	})
	if !errors.Is(err, callbackError) {
		t.Fatalf("publisher error not retained: %v", err)
	}
	if stage == "" {
		t.Fatal("publisher was not called")
	}
	if _, err := os.Stat(stage); err != nil {
		t.Fatalf("transferred stage deleted after publisher failure: %v", err)
	}
	after, _ := os.Stat(dest)
	if !os.SameFile(before, after) {
		t.Fatal("publisher failure replaced original empty destination")
	}
	entries, _ := os.ReadDir(dest)
	if len(entries) != 0 {
		t.Fatal("publisher failure published destination")
	}
	f.assertOriginalRetained(t)
}

func TestLocalUpdatePublisherCancellationRetainsTransferredStageWithoutPublishing(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	dest := filepath.Join(f.base, "publisher-canceled")
	var stage string
	err := RestoreLocalUpdateArchiveWithPublisher(ctx, f.archive, dest, f.state, true, func(proof LocalUpdatePublication) error {
		path := proof.Path()
		stage = path
		cancel()
		return ctx.Err()
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("publisher cancellation lost: %v", err)
	}
	if stage == "" {
		t.Fatal("publisher was not called")
	}
	if _, err := os.Stat(stage); err != nil {
		t.Fatalf("transferred stage deleted after publisher cancellation: %v", err)
	}
	if _, err := os.Lstat(dest); !os.IsNotExist(err) {
		t.Fatalf("publisher cancellation published destination: %v", err)
	}
	f.assertOriginalRetained(t)
}

func TestLocalUpdatePublisherOwnsFinalPublicationAfterAuthentication(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	dest := filepath.Join(f.base, "publisher-success")
	called := false
	err := RestoreLocalUpdateArchiveWithPublisher(context.Background(), f.archive, dest, f.state, true, func(proof LocalUpdatePublication) error {
		stage := proof.Path()
		called = true
		if _, err := os.Lstat(dest); !os.IsNotExist(err) {
			t.Fatal("helper published before publisher")
		}
		return publishRestoredDirectories([]restoredDirectory{{stage: stage, destination: dest}})
	})
	if err != nil {
		t.Fatal(err)
	}
	if !called {
		t.Fatal("publisher did not own publication")
	}
	if _, err := os.Stat(filepath.Join(dest, "clinic.db")); err != nil {
		t.Fatal(err)
	}
	f.assertOriginalRetained(t)
}

func TestLocalUpdatePublisherNeverReceivesInvalidArchive(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	archive := filepath.Join(f.base, "publisher-tampered.zip")
	rewriteLocalUpdateArchive(t, f.archive, archive, "tampered object")
	called := false
	err := RestoreLocalUpdateArchiveWithPublisher(context.Background(), archive, filepath.Join(f.base, "publisher-invalid"), f.state, true, func(LocalUpdatePublication) error { called = true; return nil })
	if err == nil || called {
		t.Fatalf("publisher saw unauthenticated data: called=%v error=%v", called, err)
	}
	f.assertOriginalRetained(t)
}

func localUpdateProofEntries(t *testing.T, path string) []LocalUpdatePublicationEntry {
	t.Helper()
	var entries []LocalUpdatePublicationEntry
	err := filepath.WalkDir(path, func(name string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		f, err := os.Open(name)
		if err != nil {
			return err
		}
		info, err := f.Stat()
		f.Close()
		if err != nil {
			return err
		}
		hash := ""
		if !d.IsDir() {
			hash, err = fileHash(name)
			if err != nil {
				return err
			}
		}
		entries = append(entries, LocalUpdatePublicationEntry{Path: name, Info: info, SHA256: hash})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return entries
}

func TestLocalUpdatePublisherProofRejectsChangedAuthenticatedOutput(t *testing.T) {
	for _, kind := range []string{"replacement identity", "same identity database rewrite", "same identity blob rewrite", "missing blob", "extra object"} {
		t.Run(kind, func(t *testing.T) {
			f := makeLocalUpdateFixture(t, true, false)
			dest := filepath.Join(f.base, "sealed-destination")
			rejected := false
			err := RestoreLocalUpdateArchiveWithPublisher(context.Background(), f.archive, dest, f.state, true, func(proof LocalUpdatePublication) error {
				database := filepath.Join(proof.Path(), "clinic.db")
				blob := filepath.Join(proof.Path(), "blobs", f.blob+".blob")
				switch kind {
				case "replacement identity":
					raw, e := os.ReadFile(database)
					if e != nil {
						return e
					}
					if e = os.Rename(database, database+"-original"); e != nil {
						return e
					}
					if e = os.WriteFile(database, raw, 0600); e != nil {
						return e
					}
					if e = os.Remove(database + "-original"); e != nil {
						return e
					}
				case "same identity database rewrite", "same identity blob rewrite":
					path := database
					if kind == "same identity blob rewrite" {
						path = blob
					}
					before, e := os.Open(path)
					if e != nil {
						return e
					}
					beforeInfo, e := before.Stat()
					before.Close()
					if e != nil {
						return e
					}
					if e = os.WriteFile(path, []byte("modified after authentication"), 0600); e != nil {
						return e
					}
					after, e := os.Open(path)
					if e != nil {
						return e
					}
					afterInfo, e := after.Stat()
					after.Close()
					if e != nil {
						return e
					}
					if !os.SameFile(beforeInfo, afterInfo) {
						t.Fatal("fixture replaced identity instead of rewriting in place")
					}
				case "missing blob":
					if e := os.Remove(blob); e != nil {
						return e
					}
				case "extra object":
					if e := os.WriteFile(filepath.Join(proof.Path(), "unknown"), nil, 0600); e != nil {
						return e
					}
				}
				err := proof.VerifyAgainst(localUpdateProofEntries(t, proof.Path()))
				rejected = err != nil
				return err
			})
			if err == nil || !rejected {
				t.Fatalf("publisher adopted changed authenticated output: rejected=%v error=%v", rejected, err)
			}
			if _, e := os.Stat(dest); !os.IsNotExist(e) {
				t.Fatal("changed output published destination", e)
			}
			f.assertOriginalRetained(t)
		})
	}
}

func TestLocalUpdatePublisherProofMatchesOriginalAuthenticatedInventory(t *testing.T) {
	f := makeLocalUpdateFixture(t, true, false)
	dest := filepath.Join(f.base, "sealed-valid")
	err := RestoreLocalUpdateArchiveWithPublisher(context.Background(), f.archive, dest, f.state, true, func(proof LocalUpdatePublication) error {
		return proof.VerifyAgainst(localUpdateProofEntries(t, proof.Path()))
	})
	if err != nil {
		t.Fatal(err)
	}
	f.assertOriginalRetained(t)
}
