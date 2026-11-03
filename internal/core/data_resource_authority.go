package core

import (
	"context"
	"database/sql"
	"errors"
)

// Application access does not confer membership in someone else's conversation.
func requireDataResourceAuthority(ctx context.Context, q AccessQueryer, a Actor, r DataResource) error {
	var thread string
	var err error
	switch r.Type {
	case "thread":
		thread = r.ID
	case "message":
		err = q.QueryRowContext(ctx, "SELECT thread_id FROM messages WHERE id=?", r.ID).Scan(&thread)
	case "attachment":
		err = q.QueryRowContext(ctx, "SELECT COALESCE(thread_id,'') FROM attachments WHERE id=?", r.ID).Scan(&thread)
	default:
		return nil
	}
	if errors.Is(err, sql.ErrNoRows) {
		return E("not_found", 404)
	}
	if err != nil {
		return err
	}
	if thread == "" {
		return nil
	}
	_, err = ChatThreadAccess(ctx, q, a, thread)
	return err
}
