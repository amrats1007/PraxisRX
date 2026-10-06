package platform

import (
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestChunkAuthenticationRejectsTamperAndTruncation(t *testing.T) {
	key := bytes.Repeat([]byte{7}, 32)
	plain := bytes.Repeat([]byte("protected clinical content"), 10000)
	var enc bytes.Buffer
	if err := encryptStream(&enc, bytes.NewReader(plain), key, "fixture"); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(enc.Bytes(), []byte("clinical content")) {
		t.Fatal("plaintext written")
	}
	for _, mode := range []string{"tamper", "truncate"} {
		ciphertext := append([]byte{}, enc.Bytes()...)
		if mode == "tamper" {
			ciphertext[len(ciphertext)/2] ^= 1
		} else {
			ciphertext = ciphertext[:len(ciphertext)-4]
		}
		var restored bytes.Buffer
		if err := decryptStream(&restored, bytes.NewReader(ciphertext), key, "fixture"); err == nil {
			t.Fatalf("%s accepted", mode)
		}
	}
	var restored bytes.Buffer
	if err := decryptStream(&restored, bytes.NewReader(enc.Bytes()), key, "fixture"); err != nil || !bytes.Equal(plain, restored.Bytes()) {
		t.Fatalf("roundtrip %v", err)
	}
}
func TestSnapshotDuringWritesRestoresConsistentReferencedFiles(t *testing.T) {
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
	e := core.New(db)
	backup, err := NewBackup(e, v, dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	pkg, err := backup.InitializeRecovery("portable test recovery passphrase")
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	writerErrors := make(chan error, 1)
	started := make(chan struct{})
	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := 0; i < 25; i++ {
			id := fmt.Sprintf("p%d", i)
			blob, err := v.Put([]byte("attachment " + id))
			if err != nil {
				writerErrors <- err
				return
			}
			// Use the production command boundary: domain transactions and the
			// infrastructure VACUUM share the engine's serialized write lock.
			_, err = e.Command(ctx, core.Actor{ID: "test:writer", Portal: "system"}, id, "fixture.write", id, map[string]any{"blob": blob}, func(tx *sql.Tx) (any, error) {
				_, err := tx.Exec("INSERT INTO patients(id,name,created_at) VALUES(?,?,?)", id, id, core.Now())
				if err == nil {
					_, err = tx.Exec("INSERT INTO attachments(id,patient_id,uploaded_by,name,media_type,size,blob_key,created_at) VALUES(?,?,'staff','lab.pdf','application/pdf',12,?,?)", id, id, blob, core.Now())
				}
				return map[string]any{"id": id}, err
			})
			if err != nil {
				writerErrors <- err
				return
			}
			if i == 0 {
				close(started)
			}
			time.Sleep(time.Millisecond)
		}
	}()
	select {
	case <-started:
	case err := <-writerErrors:
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if err = backup.Export(ctx, &archive); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	select {
	case err := <-writerErrors:
		t.Fatal(err)
	default:
	}
	path := filepath.Join(t.TempDir(), "active.zip")
	os.WriteFile(path, archive.Bytes(), 0600)
	dest := filepath.Join(t.TempDir(), "restored")
	if err = Restore(ctx, path, dest, pkg, "portable test recovery passphrase", true); err != nil {
		t.Fatal(err)
	}
	restoredDB, err := store.Open(ctx, filepath.Join(dest, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer restoredDB.Close()
	var patients, attachments int
	restoredDB.QueryRow("SELECT count(*) FROM patients").Scan(&patients)
	restoredDB.QueryRow("SELECT count(*) FROM attachments").Scan(&attachments)
	if patients == 0 || patients != attachments {
		t.Fatalf("snapshot inconsistent %d vs %d", patients, attachments)
	}
	rows, err := restoredDB.Query("SELECT blob_key FROM attachments")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	rv, err := OpenVault(dest, true, false)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var key string
		rows.Scan(&key)
		if _, err = rv.Get(key); err != nil {
			t.Fatal(err)
		}
	}
	for _, entry := range []string{"catalog.enc"} {
		data, err := os.ReadFile(filepath.Join(backup.repository, entry))
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(data), "runtimeKey") {
			t.Fatal("unencrypted manifest")
		}
	}
}
