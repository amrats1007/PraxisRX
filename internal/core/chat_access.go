package core

import (
	"context"
	"database/sql"
	"errors"
)

// ChatThreadContext contains immutable family and audience anchors. Membership
// is resolved on every request; a reply never grants permanent role access.
type ChatThreadContext struct {
	PatientID         string
	GuardianID        string
	DestinationKind   string
	DestinationRoleID string
}

func ChatThreadAccess(ctx context.Context, q AccessQueryer, actor Actor, id string) (ChatThreadContext, error) {
	var thread ChatThreadContext
	deny := func() (ChatThreadContext, error) { return ChatThreadContext{}, E("not_found", 404) }
	if !MessagingAvailable(actor) {
		return deny()
	}
	var portal string
	var active, restricted bool
	err := q.QueryRowContext(ctx, `SELECT portal,active,must_change FROM users WHERE id=?`, actor.ID).Scan(&portal, &active, &restricted)
	if errors.Is(err, sql.ErrNoRows) {
		return deny()
	}
	if err != nil {
		return thread, err
	}
	if !active || restricted || portal != actor.Portal {
		return deny()
	}
	var explicit bool
	err = q.QueryRowContext(ctx, `SELECT COALESCE(t.patient_id,''),COALESCE(t.guardian_id,''),t.destination_kind,t.destination_role_id,EXISTS(SELECT 1 FROM chat_members m WHERE m.thread_id=t.id AND m.user_id=?) FROM chat_threads t WHERE t.id=?`, actor.ID, id).Scan(&thread.PatientID, &thread.GuardianID, &thread.DestinationKind, &thread.DestinationRoleID, &explicit)
	if errors.Is(err, sql.ErrNoRows) {
		return deny()
	}
	if err != nil {
		return thread, err
	}
	allowed := explicit
	if !allowed && portal == "staff" {
		switch thread.DestinationKind {
		case "clinic":
			allowed = true
		case "role":
			role, err := ResolveSystemRoleID(ctx, q, actor.ID)
			if err != nil {
				return thread, err
			}
			if role == thread.DestinationRoleID && role != "guardian" {
				_, err := ReadSystemRole(ctx, q, role)
				if err == nil {
					allowed = true
				} else {
					var domain *Error
					if !errors.As(err, &domain) || domain.Status != 404 {
						return thread, err
					}
				}
			}
		}
	}
	if !allowed {
		return deny()
	}
	if portal == "guardian" {
		if thread.PatientID == "" || thread.GuardianID != "" && thread.GuardianID != actor.ID {
			return deny()
		}
		// Earliest private conversations can lack a guardian_id anchor. Their
		// explicit guardian membership still requires that guardian's exact
		// verified patient binding, without changing the saved audience.
		if thread.GuardianID == "" {
			var bound bool
			err = q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM bindings WHERE guardian_id=? AND patient_id=? AND revoked_at IS NULL AND verified_by<>'' AND verified_at<>'')`, actor.ID, thread.PatientID).Scan(&bound)
			if err != nil {
				return thread, err
			}
			if !bound {
				return deny()
			}
		}
	}
	// Family conversations retain the original verified binding for all readers,
	// including staff who reach a shared destination dynamically.
	if thread.GuardianID != "" {
		var bound bool
		err = q.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM bindings b JOIN users u ON u.id=b.guardian_id WHERE b.guardian_id=? AND b.patient_id=? AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'' AND u.portal='guardian' AND u.active=1) AND EXISTS(SELECT 1 FROM chat_members WHERE thread_id=? AND user_id=?)`, thread.GuardianID, thread.PatientID, id, thread.GuardianID).Scan(&bound)
		if err != nil {
			return thread, err
		}
		if !bound {
			return deny()
		}
	}
	return thread, nil
}

// Reading an existing shared conversation remains possible while its audience
// is unavailable. New messages and files require a current eligible recipient,
// including when an earlier successful command is replayed.
func ChatThreadSendAccess(ctx context.Context, q AccessQueryer, actor Actor, id string) (ChatThreadContext, error) {
	thread, err := ChatThreadAccess(ctx, q, actor, id)
	if err != nil || thread.DestinationKind == "private" {
		return thread, err
	}
	unavailable := E("chat_destination_unavailable", 409)
	switch thread.DestinationKind {
	case "clinic":
	case "role":
		if thread.DestinationRoleID == "" || thread.DestinationRoleID == "guardian" {
			return thread, unavailable
		}
		if _, err := ReadSystemRole(ctx, q, thread.DestinationRoleID); err != nil {
			var domain *Error
			if errors.As(err, &domain) && domain.Status == 404 {
				return thread, unavailable
			}
			return thread, err
		}
	default:
		return thread, unavailable
	}
	rows, err := q.QueryContext(ctx, `SELECT id FROM users WHERE portal='staff' AND active=1 AND must_change=0`)
	if err != nil {
		return thread, err
	}
	var recipients []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return thread, err
		}
		recipients = append(recipients, id)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return thread, err
	}
	for _, id := range recipients {
		if thread.DestinationKind == "clinic" {
			return thread, nil
		}
		role, err := ResolveSystemRoleID(ctx, q, id)
		if err != nil {
			return thread, err
		}
		if role == thread.DestinationRoleID {
			return thread, nil
		}
	}
	return thread, unavailable
}
