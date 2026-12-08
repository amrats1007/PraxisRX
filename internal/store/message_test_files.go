package store

import (
	"context"
	"database/sql"
)

// applyMessageTestFiles is migration 3. It adds the files of a guardian's
// requested-test result shown in the automatic message that announced it.
// Files the guardian later removes from the result no longer exist in
// guardian_test_submission_files and drop out at read time.
func applyMessageTestFiles(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, `CREATE TABLE IF NOT EXISTS family_conversation_message_test_files(message_id TEXT NOT NULL REFERENCES family_conversation_messages(id), test_order_id TEXT NOT NULL, file_id TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(message_id,file_id))`)
	return err
}
