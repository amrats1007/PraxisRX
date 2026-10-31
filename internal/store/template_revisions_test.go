package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestTemplateRevisionMigrationPreservesLegacyTemplates(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-templates.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	legacy := strings.Replace(Schema, " revision INTEGER NOT NULL DEFAULT 1,", "", 1)
	if _, err = db.Exec(legacy); err != nil {
		t.Fatal(err)
	}
	bodies := map[string]string{
		"z-root":       `{"familyId":"z-root","fields":[]}`,
		"b-second":     `{"familyId":"z-root","sourceTemplateId":"z-root","fields":[]}`,
		"a-third":      `{"familyId":"z-root","sourceTemplateId":"z-root","fields":[]}`,
		"other":        `{}`,
		"legacy-root":  `{}`,
		"legacy-child": `{"familyId":"legacy-root","sourceTemplateId":"legacy-root"}`,
	}
	for _, id := range []string{"z-root", "b-second", "a-third", "other", "legacy-root", "legacy-child"} {
		if _, err = db.Exec("INSERT INTO print_templates(id,name,body,status,version,tested_at,tested_by,test_reason,created_at) VALUES(?,'Same name',?,'published',3,'tested','staff','retained','same-time')", id, bodies[id]); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	want := map[string]int64{"z-root": 1, "b-second": 2, "a-third": 3, "other": 1, "legacy-root": 1, "legacy-child": 2}
	for pass := 0; pass < 2; pass++ {
		db, err = Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		for id, revision := range want {
			var gotRevision, version int64
			var body, status, testedAt, testedBy, reason string
			err = db.QueryRow("SELECT revision,version,body,status,tested_at,tested_by,test_reason FROM print_templates WHERE id=?", id).Scan(&gotRevision, &version, &body, &status, &testedAt, &testedBy, &reason)
			if err != nil {
				t.Fatal(err)
			}
			if gotRevision != revision || version != 3 || body != bodies[id] || status != "published" || testedAt != "tested" || testedBy != "staff" || reason != "retained" {
				t.Fatalf("migration/reopen changed %s: revision=%d version=%d body=%s status=%s", id, gotRevision, version, body, status)
			}
		}
		if pass == 0 {
			if _, err = db.Exec("UPDATE print_templates SET revision=8 WHERE id='a-third'"); err != nil {
				t.Fatal(err)
			}
			want["a-third"] = 8
		}
		db.Close()
	}
}
