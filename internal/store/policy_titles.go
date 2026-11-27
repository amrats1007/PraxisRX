package store

import (
	"context"
	"database/sql"
)

// The privacy and refund policies were renamed. Versions still carrying the
// shipped default titles take the new names once; their content, versions and
// acknowledgements are untouched, and a title the clinic chooses later stays.
func applyPolicyTitleRename(ctx context.Context, tx *sql.Tx) error {
	const marker = "policy-titles-renamed-v1"
	var applied bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)", marker).Scan(&applied); err != nil || applied {
		return err
	}
	// Older releases seeded the English titles in sentence case.
	for _, rename := range []struct{ kind, language, from, to string }{
		{"privacy", "ar", "الخصوصية", "الخصوصية وتأمين البيانات"},
		{"privacy", "en", "Privacy Policy", "Privacy and Data Security"},
		{"privacy", "en", "Privacy policy", "Privacy and Data Security"},
		{"refund", "ar", "الاسترداد", "شروط الاسترداد"},
		{"refund", "en", "Refund Policy", "Refund Terms"},
		{"refund", "en", "Refund policy", "Refund Terms"},
	} {
		if _, err := tx.ExecContext(ctx, "UPDATE policies SET title=? WHERE kind=? AND language=? AND title=?", rename.to, rename.kind, rename.language, rename.from); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
