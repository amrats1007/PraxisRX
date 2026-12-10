package clinic

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/core"
)

// The message composer accepts at most this many characters; the automatic
// message stays inside the same limit.
const guardianResultMessageRunes = 4000

// postGuardianTestResultMessage tells the clinic team, in the guardian's
// conversation, that the guardian sent (or updated) a requested test's result.
// It runs in the submission's transaction, so the message exists exactly when
// the submission does, and a replayed submission adds no second message.
func postGuardianTestResultMessage(ctx context.Context, tx *sql.Tx, guardian core.Actor, orderID, result string, attachments []string, updated bool, now string) error {
	var patient, name string
	if err := tx.QueryRowContext(ctx, `SELECT patient_id,name FROM test_orders WHERE id=?`, orderID).Scan(&patient, &name); err != nil {
		return err
	}
	body := guardianTestResultMessageBody(guardian.Language != "en", strings.TrimSpace(name), result, len(attachments), updated)
	var conversation string
	var last int64
	err := tx.QueryRowContext(ctx, `SELECT id,last_seq FROM family_conversations WHERE guardian_id=?`, guardian.ID).Scan(&conversation, &last)
	if errors.Is(err, sql.ErrNoRows) {
		conversation = core.ID()
		_, err = tx.ExecContext(ctx, `INSERT INTO family_conversations(id,guardian_id,created_at) VALUES(?,?,?)`, conversation, guardian.ID, now)
	}
	if err != nil {
		return err
	}
	seq := last + 1
	message := core.ID()
	if _, err := tx.ExecContext(ctx, `INSERT INTO family_conversation_messages(id,conversation_id,seq,author_id,author_portal,body,patient_id,created_at)
		VALUES(?,?,?,?,'guardian',?,?,?)`, message, conversation, seq, guardian.ID, body, patient, now); err != nil {
		return err
	}
	// The result's files are shown in the message itself, read from the test.
	for position, file := range attachments {
		if _, err := tx.ExecContext(ctx, `INSERT INTO family_conversation_message_test_files(message_id,test_order_id,file_id,position) VALUES(?,?,?,?)`,
			message, orderID, file, position); err != nil {
			return err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE family_conversations SET last_seq=?,last_message_at=? WHERE id=?`, seq, now, conversation); err != nil {
		return err
	}
	// The guardian has read their own message.
	if _, err := tx.ExecContext(ctx, `INSERT INTO family_conversation_reads(conversation_id,user_id,seq,read_at) VALUES(?,?,?,?)
		ON CONFLICT(conversation_id,user_id) DO UPDATE SET seq=excluded.seq,read_at=excluded.read_at WHERE excluded.seq>family_conversation_reads.seq`, conversation, guardian.ID, seq, now); err != nil {
		return err
	}
	// Same event a guardian's own message raises: it refreshes the team's
	// inbox and notifies team members who can read messages.
	_, err = tx.ExecContext(ctx, `INSERT INTO outbox(id,actor_id,action,resource,created_at) VALUES(?,?,'conversation.message',?,?)`, core.ID(), guardian.ID, guardian.ID, now)
	return err
}

func guardianTestResultMessageBody(ar bool, name, result string, attachments int, updated bool) string {
	if name == "" {
		name = "—"
	}
	result = strings.TrimSpace(result)
	var heading, resultLabel, files string
	// The files themselves appear under the message; the count keeps the
	// inbox preview and notification text meaningful.
	switch {
	case ar && updated:
		heading = fmt.Sprintf("تحديث نتيجة الفحص المطلوب «%s»", name)
	case ar:
		heading = fmt.Sprintf("نتيجة الفحص المطلوب «%s»", name)
	case updated:
		heading = fmt.Sprintf("Updated result for the requested test “%s”", name)
	default:
		heading = fmt.Sprintf("Result for the requested test “%s”", name)
	}
	if ar {
		resultLabel = "النتيجة:"
	} else {
		resultLabel = "Result:"
	}
	if attachments > 0 {
		if ar {
			files = fmt.Sprintf("المرفقات: %d", attachments)
		} else {
			files = fmt.Sprintf("Attachments: %d", attachments)
		}
	}
	parts := []string{heading}
	if result != "" {
		parts = append(parts, resultLabel+"\n"+result)
	}
	if files != "" {
		parts = append(parts, files)
	}
	body := strings.Join(parts, "\n\n")
	if utf8.RuneCountInString(body) > guardianResultMessageRunes {
		if result != "" && files != "" {
			prefix := heading + "\n\n" + resultLabel + "\n"
			suffix := "\n\n" + files
			budget := guardianResultMessageRunes - utf8.RuneCountInString(prefix) - utf8.RuneCountInString(suffix) - 1
			if budget > 0 {
				resultRunes := []rune(result)
				if len(resultRunes) > budget {
					return prefix + string(resultRunes[:budget]) + "…" + suffix
				}
			}
		}
		runes := []rune(body)
		body = string(runes[:guardianResultMessageRunes-1]) + "…"
	}
	return body
}
