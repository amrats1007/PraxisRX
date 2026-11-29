package platform

import (
	"bytes"
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestVaultAuthenticatedImmutableAndKeyLoss(t *testing.T) {
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	id, err := v.Put([]byte("clinical secret"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = v.Get("../../keys/runtime.key"); err == nil {
		t.Fatal("traversal")
	}
	b, err := v.Get(id)
	if err != nil || string(b) != "clinical secret" {
		t.Fatalf("%s %v", b, err)
	}
	path := filepath.Join(dir, "blobs", id+".blob")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	raw[len(raw)-1] ^= 1
	os.WriteFile(path, raw, 0600)
	if _, err = v.Get(id); err == nil {
		t.Fatal("tamper accepted")
	}
	os.Remove(filepath.Join(dir, "keys", "runtime.key"))
	if _, err = OpenVault(dir, true, true); err == nil {
		t.Fatal("replacement key silently created")
	}
}
func TestPortableBackupRecoveryAndWrongPassphraseNoOverwrite(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec("INSERT INTO patients(id,name,created_at) VALUES('p','Patient',?)", core.Now())
	if err != nil {
		t.Fatal(err)
	}
	blob, err := v.Put([]byte("immutable attachment"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("INSERT INTO attachments(id,patient_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES('attachment','p','staff','lab.pdf','application/pdf',20,?,?)", blob, core.Now())
	if err != nil {
		t.Fatal(err)
	}
	report, err := v.Put([]byte("guardian report"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO test_orders(id,patient_id,name,category,created_at) VALUES('order','p','CBC','lab','now');
		INSERT INTO guardian_test_submissions(test_order_id,guardian_id,result,submitted_at) VALUES('order','guardian','','now');
		INSERT INTO guardian_test_submission_files(id,test_order_id,guardian_id,name,media_type,size,blob_key,linked,created_at)
		VALUES('report','order','guardian','report.pdf','application/pdf',15,?,1,'now')`, report); err != nil {
		t.Fatal(err)
	}
	backup, err := NewBackup(core.New(db), v, dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if backup.Ready() {
		t.Fatal("recovery not initialized")
	}
	pass := "correct horse backup phrase"
	pkg, err := backup.InitializeRecovery(pass)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err = backup.Export(ctx, &out); err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(t.TempDir(), "portable.zip")
	if err = os.WriteFile(archive, out.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(t.TempDir(), "restored")
	if err = Restore(ctx, archive, dest, pkg, "wrong password", true); err == nil {
		t.Fatal("wrong pass accepted")
	}
	if entries, e := os.ReadDir(dest); e == nil && len(entries) != 0 {
		t.Fatal("wrong pass wrote data")
	}
	if err = Restore(ctx, archive, dest, pkg, pass, true); err != nil {
		t.Fatal(err)
	}
	restored, err := OpenVault(dest, true, false)
	if err != nil {
		t.Fatal(err)
	}
	b, err := restored.Get(blob)
	if err != nil || string(b) != "immutable attachment" {
		t.Fatalf("restored attachment %s %v", b, err)
	}
	if b, err = restored.Get(report); err != nil || string(b) != "guardian report" {
		t.Fatalf("restored guardian report %s %v", b, err)
	}
	restoredDB, err := store.Open(ctx, filepath.Join(dest, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer restoredDB.Close()
	var name string
	if err = restoredDB.QueryRow("SELECT name FROM patients WHERE id='p'").Scan(&name); err != nil || name != "Patient" {
		t.Fatalf("restore SQL %v %s", err, name)
	}
	if err = Restore(ctx, archive, dest, pkg, pass, true); err == nil {
		t.Fatal("nonempty destination overwritten")
	}
	var exported bytes.Buffer
	if err = backup.Export(ctx, io.Writer(&exported)); err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(exported.Bytes(), []byte("PK")) {
		t.Fatal("portable archive missing")
	}
}
func TestSnapshotCommandRetriesReuseArtifact(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["backup.create"]','now')`); err != nil {
		t.Fatal(err)
	}
	b, err := NewBackup(core.New(db), v, dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.InitializeRecovery("idempotent backup passphrase"); err != nil {
		t.Fatal(err)
	}
	ctx = WithBackupCommandKey(core.WithActor(ctx, core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"backup.create"}}), "snapshot-request")
	first, err := b.Snapshot(ctx)
	if err != nil {
		t.Fatal(err)
	}
	second, err := b.Snapshot(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if first != second {
		t.Fatal("request retry produced another artifact")
	}
	if _, err = db.Exec(`UPDATE users SET permissions='[]' WHERE id='staff'`); err != nil {
		t.Fatal(err)
	}
	if _, err = b.Snapshot(ctx); err == nil {
		t.Fatal("cached snapshot revived revoked permission")
	}
}
func TestRecoveryEnvelopeCorruptionIsNotReportedReady(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	repo := t.TempDir()
	b, err := NewBackup(core.New(db), v, dir, repo)
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := b.InitializeRecovery("recovery integrity passphrase")
	if err != nil {
		t.Fatal(err)
	}
	pkg[len(pkg)-3] ^= 1
	if err = os.WriteFile(filepath.Join(dir, "keys", "recovery.pkg"), pkg, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = NewBackup(core.New(db), v, dir, repo); err == nil {
		t.Fatal("corrupt recovery state reported ready")
	}
}
