package auth

import (
	"context"
	"database/sql"
	"embed"
	"fmt"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

//go:embed default-policies/*.txt
var defaultPolicyTexts embed.FS

var defaultPolicyCatalog = []struct {
	kind, language, title string
}{
	{"terms", "ar", "شروط الاستخدام"},
	{"terms", "en", "Terms of Use"},
	{"privacy", "ar", "الخصوصية وتأمين البيانات"},
	{"privacy", "en", "Privacy and Data Security"},
	{"refund", "ar", "شروط الاسترداد"},
	{"refund", "en", "Refund Terms"},
}

// EnsureDefaultPolicies initializes published bilingual policies for kinds
// without any existing version, preserving clinic-authored policies and consent.
func EnsureDefaultPolicies(ctx context.Context, db *sql.DB, now func() time.Time) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Snapshot existing kinds before the first insertion. An Arabic default
	// inserted below must not suppress its matching English default, while any
	// preexisting clinic version or draft suppresses both generic translations.
	rows, err := tx.QueryContext(ctx, "SELECT DISTINCT kind FROM policies")
	if err != nil {
		return err
	}
	existing := map[string]bool{}
	for rows.Next() {
		var kind string
		if err := rows.Scan(&kind); err != nil {
			rows.Close()
			return err
		}
		existing[kind] = true
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}
	stamp := core.Time(now())
	for _, policy := range defaultPolicyCatalog {
		if existing[policy.kind] {
			continue
		}
		text, err := defaultPolicyTexts.ReadFile("default-policies/" + policy.kind + "-" + policy.language + ".txt")
		if err != nil {
			return fmt.Errorf("read default %s/%s policy: %w", policy.kind, policy.language, err)
		}
		content := strings.TrimSpace(string(text))
		if content == "" || len(content) > 200000 {
			return fmt.Errorf("invalid default %s/%s policy content", policy.kind, policy.language)
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,?,?,?,1,1,?)", core.ID(), policy.kind, policy.language, policy.title, content, stamp); err != nil {
			return fmt.Errorf("seed default %s/%s policy: %w", policy.kind, policy.language, err)
		}
	}
	return tx.Commit()
}
