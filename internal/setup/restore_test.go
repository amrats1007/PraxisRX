package setup

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
)

type restoreFixture struct {
	request           RestoreRequest
	pkg               []byte
	blob, fingerprint string
}

func portableClinic(t *testing.T) restoreFixture {
	t.Helper()
	ctx := context.Background()
	base := t.TempDir()
	data := filepath.Join(base, "source")
	v, err := platform.OpenVault(data, true, true)
	if err != nil {
		t.Fatal(err)
	}
	tls, err := platform.ProvisionTLS(v, "https://old-clinic:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	blob, err := v.Put([]byte("original clinical attachment"))
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(data, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for key, value := range map[string]string{"tls.caBlobKey": tls.CAPrivateBlobKey, "clinic.name": "Original clinic", "fixture.attachment": blob} {
		if _, err = db.Exec("INSERT INTO settings(key,value,updated_at) VALUES(?,?,?)", key, value, core.Now()); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.Exec("INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('original-admin','staff','doctor','Original doctor','retained-password-hash',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	b, err := platform.NewBackup(core.New(db), v, data, filepath.Join(base, "backups"))
	if err != nil {
		t.Fatal(err)
	}
	phrase := "original clinic recovery phrase"
	pkg, err := b.InitializeRecovery(phrase)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err = b.Export(ctx, &out); err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(base, "portable.zip")
	if err = os.WriteFile(archive, out.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	return restoreFixture{RestoreRequest{Archive: archive, Passphrase: phrase}, pkg, blob, tls.Fingerprint}
}

// The external SCM/trust/UI operations are faked; decryption, SQLite, blobs,
// restored TLS and subsequent backup use the production implementations.
type portableEffects struct {
	*testEffects
	fixture  restoreFixture
	restores int
}

func (f *portableEffects) RunServer(ctx context.Context, p Plan, args []string, secret string) error {
	switch args[0] {
	case "restore":
		if args[4] == f.fixture.request.Archive {
			return errors.New("restore consumed the unprotected external source")
		}
		f.commands = append(f.commands, "restore")
		f.secrets = append(f.secrets, secret)
		f.restores++
		for _, arg := range args {
			if strings.Contains(arg, f.fixture.request.Passphrase) {
				return errors.New("phrase leaked into arguments")
			}
		}
		pkg, err := platform.PortableRecoveryPackage(args[4])
		if err != nil {
			return err
		}
		return platform.RestoreWithState(ctx, args[4], p.Runtime.DataDir, p.Runtime.StateDir, pkg, secret, true)
	case "tls-restore", "tls-check":
		f.commands = append(f.commands, args[0])
		v, err := platform.OpenVaultWithState(p.Runtime.DataDir, p.Runtime.StateDir, true, false)
		if err != nil {
			return err
		}
		db, err := store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
		if err != nil {
			return err
		}
		defer db.Close()
		var ref string
		if err = db.QueryRow("SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&ref); err != nil {
			return err
		}
		if args[0] == "tls-check" {
			return platform.ValidateTLS(v, p.Runtime.LANOrigin, ref)
		}
		material, err := platform.ResumeRestoredTLS(v, ref, p.Runtime.LANOrigin, p.SANs)
		if err != nil {
			return err
		}
		if material.Fingerprint != f.fixture.fingerprint {
			return errors.New("clinic root changed")
		}
		return nil
	case "backup":
		f.commands = append(f.commands, "backup")
		v, err := platform.OpenVaultWithState(p.Runtime.DataDir, p.Runtime.StateDir, true, false)
		if err != nil {
			return err
		}
		db, err := store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
		if err != nil {
			return err
		}
		defer db.Close()
		b, err := platform.NewBackup(core.New(db), v, p.Runtime.DataDir, p.Runtime.BackupDir)
		if err != nil {
			return err
		}
		_, err = b.Snapshot(ctx)
		return err
	}
	return f.testEffects.RunServer(ctx, p, args, secret)
}

func TestInstallFromBackupRestoresClinicAndResumesWithoutReplay(t *testing.T) {
	fixture := portableClinic(t)
	p := testPlan(t)
	fx := &portableEffects{testEffects: &testEffects{failReady: true}, fixture: fixture}
	var progress []string
	result, err := InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, func(s string) { progress = append(progress, s) })
	if err == nil {
		t.Fatal("expected readiness failure")
	}
	if fx.service.Exists || fx.trusted {
		t.Fatal("failed setup left new host effects")
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	if j.Restore == nil || !j.Restore.Complete || j.Complete {
		t.Fatal("restoration checkpoint not retained")
	}
	db, err := store.Open(context.Background(), filepath.Join(p.Runtime.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	var name, hash string
	if err = db.QueryRow("SELECT value FROM settings WHERE key='clinic.name'").Scan(&name); err != nil || name != "Original clinic" {
		t.Fatal("clinic settings lost", err)
	}
	if err = db.QueryRow("SELECT password_hash FROM users WHERE id='original-admin'").Scan(&hash); err != nil || hash != "retained-password-hash" {
		t.Fatal("account lost", err)
	}
	if _, err = db.Exec("UPDATE settings SET value='Work after restore' WHERE key='clinic.name'"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	v, err := platform.OpenVaultWithState(p.Runtime.DataDir, p.Runtime.StateDir, true, false)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := v.Get(fixture.blob)
	if err != nil || string(plain) != "original clinical attachment" {
		t.Fatal("attachment lost", err)
	}
	fx.failReady = false
	// Once the data checkpoint is recorded the source disk is no longer required.
	if err = os.Remove(fixture.request.Archive); err != nil {
		t.Fatal(err)
	}
	result, err = Install(context.Background(), p, testPayload(t), "", fx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !result.Restored || result.BootstrapToken != "" || result.RecoveryPassphrase != "" || fx.restores != 1 {
		t.Fatal("restored result/retry is incorrect")
	}
	for _, cmd := range fx.commands {
		if cmd == "init" || cmd == "tls" || cmd == "tls-resume" {
			t.Fatal("restoration initialized a new clinic", fx.commands)
		}
	}
	saved, err := os.ReadFile(p.RecoveryFile)
	if err != nil || !bytes.Equal(saved, fixture.pkg) {
		t.Fatal("recovery package changed")
	}
	db, err = store.Open(context.Background(), filepath.Join(p.Runtime.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow("SELECT value FROM settings WHERE key='clinic.name'").Scan(&name); err != nil || name != "Work after restore" {
		t.Fatal("retry replayed archive")
	}
	raw, _ := json.Marshal(j)
	encoded, _ := json.Marshal(result)
	if strings.Contains(string(raw)+string(encoded)+strings.Join(progress, " "), fixture.request.Passphrase) {
		t.Fatal("phrase escaped private channel")
	}
}

func TestInstallFromBackupRejectsWrongPhraseBeforeHostChanges(t *testing.T) {
	fixture := portableClinic(t)
	p := testPlan(t)
	fx := &portableEffects{testEffects: &testEffects{}, fixture: fixture}
	fixture.request.Passphrase = "wrong original recovery phrase"
	_, err := InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, nil)
	if err == nil || fx.prepared || len(fx.commands) != 0 {
		t.Fatal("wrong phrase reached host changes", err)
	}
	if _, err = os.Stat(p.JournalFile); !os.IsNotExist(err) {
		t.Fatal("wrong phrase wrote installer journal")
	}
}

func TestInstallFromBackupNeverAdoptsExistingClinic(t *testing.T) {
	fixture := portableClinic(t)
	p := testPlan(t)
	fx := &portableEffects{testEffects: &testEffects{}, fixture: fixture}
	if err := osMkdirWrite(p.Runtime.DataDir, "clinic.db", []byte("existing clinic")); err != nil {
		t.Fatal(err)
	}
	_, err := InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, nil)
	if err == nil || len(fx.commands) != 0 {
		t.Fatal("existing data accepted")
	}
	data, _ := os.ReadFile(filepath.Join(p.Runtime.DataDir, "clinic.db"))
	if string(data) != "existing clinic" {
		t.Fatal("existing clinic overwritten")
	}
}

func osMkdirWrite(dir, name string, data []byte) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, name), data, 0600)
}

type lostRestoreReceiptEffects struct{ *portableEffects }

func (f *lostRestoreReceiptEffects) CheckPublicationPath(ctx context.Context, p Plan, path string) error {
	if f.restores > 0 && path == p.JournalFile {
		return errors.New("synthetic lost restoration receipt")
	}
	return f.portableEffects.CheckPublicationPath(ctx, p, path)
}

func TestInstallFromBackupAmbiguousPublicationNeverReplays(t *testing.T) {
	fixture := portableClinic(t)
	p := testPlan(t)
	fx := &lostRestoreReceiptEffects{&portableEffects{testEffects: &testEffects{}, fixture: fixture}}
	_, err := InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, nil)
	if err == nil || fx.restores != 1 || fx.service.Exists {
		t.Fatal("expected failed checkpoint publication")
	}
	if _, err = os.Stat(filepath.Join(p.Runtime.DataDir, "clinic.db")); err != nil {
		t.Fatal("restored data was removed")
	}
	_, err = InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, nil)
	if !errors.Is(err, ErrRestorePending) || fx.restores != 1 {
		t.Fatal("ambiguous restoration replayed archive", err)
	}
}

func corruptPortableSnapshot(t *testing.T, path string) {
	t.Helper()
	archive, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	writer := zip.NewWriter(&out)
	for _, file := range archive.File {
		reader, e := file.Open()
		if e != nil {
			t.Fatal(e)
		}
		data, e := io.ReadAll(reader)
		reader.Close()
		if e != nil {
			t.Fatal(e)
		}
		if strings.HasPrefix(file.Name, "snapshot-") {
			data[len(data)/2] ^= 0xff
		}
		entry, e := writer.Create(file.Name)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = entry.Write(data); e != nil {
			t.Fatal(e)
		}
	}
	archive.Close()
	if err = writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, out.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestInstallFromBackupCorruptionRetainsNoPlaintextAndAllowsCorrectedInput(t *testing.T) {
	fixture := portableClinic(t)
	p := testPlan(t)
	fx := &portableEffects{testEffects: &testEffects{}, fixture: fixture}
	original, err := os.ReadFile(fixture.request.Archive)
	if err != nil {
		t.Fatal(err)
	}
	corruptPortableSnapshot(t, fixture.request.Archive)
	_, err = InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, nil)
	if !errors.Is(err, ErrRestoreArchive) || fx.service.Exists {
		t.Fatal("corrupt archive accepted", err)
	}
	if emptyDirectory(p.Runtime.DataDir) != nil || emptyDirectory(p.Runtime.StateDir) != nil {
		t.Fatal("corrupt restore retained plaintext/key output")
	}
	if err = os.WriteFile(fixture.request.Archive, original, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = InstallFromBackup(context.Background(), p, testPayload(t), fixture.request, fx, nil); err != nil {
		t.Fatal("clean failed restore cannot retry a corrected archive", err)
	}
}
