package store

import (
	"context"
	"database/sql"
	"encoding/json"
)

// Revision is the saved template's position in its family, independent of the
// concurrency version changed by physical testing and publication.
func applyTemplateRevisions(ctx context.Context, tx *sql.Tx) error {
	var present int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM pragma_table_info('print_templates') WHERE name='revision'").Scan(&present); err != nil {
		return err
	}
	if present != 0 {
		return nil
	}
	if _, err := tx.ExecContext(ctx, "ALTER TABLE print_templates ADD COLUMN revision INTEGER NOT NULL DEFAULT 1"); err != nil {
		return err
	}
	// Saved rows are immutable and inserted in family order. rowid also retains
	// that order for saves with identical timestamps or a corrected server clock.
	rows, err := tx.QueryContext(ctx, "SELECT id,body FROM print_templates ORDER BY rowid")
	if err != nil {
		return err
	}
	type numberedTemplate struct {
		id       string
		revision int64
	}
	var updates []numberedTemplate
	counts := map[string]int64{}
	for rows.Next() {
		var id, body string
		if err = rows.Scan(&id, &body); err != nil {
			rows.Close()
			return err
		}
		var metadata struct {
			FamilyID string `json:"familyId"`
		}
		if json.Unmarshal([]byte(body), &metadata) != nil || metadata.FamilyID == "" {
			metadata.FamilyID = id
		}
		counts[metadata.FamilyID]++
		updates = append(updates, numberedTemplate{id, counts[metadata.FamilyID]})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, row := range updates {
		if _, err = tx.ExecContext(ctx, "UPDATE print_templates SET revision=? WHERE id=?", row.revision, row.id); err != nil {
			return err
		}
	}
	return nil
}
