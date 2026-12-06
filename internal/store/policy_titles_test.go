package store

import (
	"path/filepath"
	"testing"
)

func TestPolicyTitleRenameRenamesShippedDefaultsOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	// Recreate a database opened before the rename: shipped titles, a clinic
	// title, and no migration marker yet.
	if _, err := db.Exec(`DELETE FROM data_migrations WHERE key='policy-titles-renamed-v1';
INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES
('privacy-ar','privacy','ar','الخصوصية','نص',1,1,'old'),
('privacy-en','privacy','en','Privacy Policy','Text',1,1,'old'),
('refund-ar','refund','ar','الاسترداد','نص',1,1,'old'),
('refund-en','refund','en','Refund Policy','Text',1,1,'old'),
('refund-en-legacy','refund','en','Refund policy','Text',2,1,'old'),
('privacy-en-legacy','privacy','en','Privacy policy','Text',2,1,'old'),
('refund-ar-draft','refund','ar','الاسترداد','مسودة',2,0,'old'),
('terms-ar','terms','ar','شروط الاستخدام','نص',1,1,'old'),
('privacy-ar-clinic','privacy','ar','سياسة العيادة للخصوصية','نص العيادة',2,1,'old');`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	want := map[string]string{
		"privacy-ar": "الخصوصية وتأمين البيانات", "privacy-en": "Privacy and Data Security",
		"refund-ar": "شروط الاسترداد", "refund-en": "Refund Terms", "refund-ar-draft": "شروط الاسترداد",
		"refund-en-legacy": "Refund Terms", "privacy-en-legacy": "Privacy and Data Security",
		"terms-ar": "شروط الاستخدام", "privacy-ar-clinic": "سياسة العيادة للخصوصية",
	}
	titles := func() map[string]string {
		db, err := openAsPreLedger(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		rows, err := db.Query("SELECT id,title,content,version FROM policies")
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		out := map[string]string{}
		for rows.Next() {
			var id, title, content string
			var version int
			if err := rows.Scan(&id, &title, &content, &version); err != nil {
				t.Fatal(err)
			}
			if content == "" || version == 0 {
				t.Fatalf("rename changed policy %s content or version", id)
			}
			out[id] = title
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		return out
	}
	for id, title := range titles() {
		if want[id] != title {
			t.Fatalf("policy %s title %q, want %q", id, title, want[id])
		}
	}
	// After the one-time rename, a clinic may choose the old wording again.
	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("UPDATE policies SET title='الخصوصية' WHERE id='privacy-ar'"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if got := titles()["privacy-ar"]; got != "الخصوصية" {
		t.Fatalf("reopening renamed a clinic-chosen title again: %q", got)
	}
}
